// Linux transport for the synchronous Rattle callbacks in io.rt.
// A socket handles one HTTP request or upgrades to a WebSocket. Keep all
// buffers per connection and release HTTP storage as soon as the upgrade ends.
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/sendfile.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#include <mbedtls/base64.h>
#include <mbedtls/sha1.h>
#include <picohttpparser.h>
#include <wslay/wslay.h>

enum { MAX_CLIENTS = 512, MAX_HEADER = 16384, MAX_BODY = 65536,
       MAX_FRAME = 4 * 1024 * 1024, MAX_QUEUE = 1024 * 1024 };
typedef struct {
    int fd, file;
    uint64_t id, started;
    off_t remaining;
    bool dead, replied, head_only, headers_complete;
    char *input, *output;
    size_t used, capacity, decoded, sent, size, tail, budget;
    struct phr_chunked_decoder decoder;
    wslay_event_context_ptr ws;
} Conn;

typedef struct {
    const char *method, *path, *body, *query;
    size_t method_len, path_len, body_len, query_len, count;
    struct phr_header headers[96];
    int minor;
} Request;

typedef void (*Event)(void *, uint64_t, int);
static Event dispatch;
static void *state;
static int listener = -1;
static volatile sig_atomic_t stopping;
static Conn *clients[MAX_CLIENTS];
static size_t count;
static uint64_t serial;

// Borrowed only during synchronous callbacks. Never retain a Rattle pointer.
static Conn *current;
static Request *request;
static const struct wslay_event_on_msg_recv_arg *message;
void close_database(void);

uint64_t milliseconds(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}
int64_t seconds_now(void) { return (int64_t)time(NULL); }

static bool matches(const char *s, size_t n, const char *key) {
    return n == strlen(key) && !strncasecmp(s, key, n);
}

static const struct phr_header *header(const Request *r, const char *key) {
    for (size_t i = 0; i < r->count; i++) {
        const struct phr_header *h = r->headers + i;
        if (matches(h->name, h->name_len, key)) return h;
    }
    return NULL;
}

const char *http_part(const char *key, size_t *len) {
    *len = 0;
    if (message && !strcmp(key, "ws")) {
        *len = message->msg_length;
        return (const char *)message->msg;
    }
    const Request *r = request;
    if (!r) return "";
    if (!strcmp(key, "@m")) { *len = r->method_len; return r->method; }
    if (!strcmp(key, "@u")) { *len = r->path_len; return r->path; }
    if (!strcmp(key, "@b")) { *len = r->body_len; return r->body; }
    if (!strcmp(key, "@q")) { *len = r->query_len; return r->query; }
    const struct phr_header *h = header(r, key);
    if (!h) return "";
    *len = h->value_len;
    return h->value;
}

static const char *reason(int code) {
    switch (code) {
    case 200: return "OK";
    case 303: return "See Other";
    case 400: return "Bad Request";
    case 401: return "Unauthorized";
    case 403: return "Forbidden";
    case 404: return "Not Found";
    case 413: return "Content Too Large";
    case 429: return "Too Many Requests";
    default: return "Internal Server Error";
    }
}

static void response(Conn *c, int code, const char *headers, const char *data, size_t n) {
    if (c->replied || c->dead) return;
    c->replied = true;
    char buf[2048];
    int len = snprintf(buf, sizeof buf,
        "HTTP/1.1 %d %s\r\nConnection: close\r\nContent-Length: %zu\r\n%s\r\n",
        code, reason(code), n, headers);
    size_t bytes = data && !c->head_only ? n : 0;
    if (len < 0 || (size_t)len >= sizeof buf || bytes > 8 * 1024 * 1024 ||
        !(c->output = malloc(len + bytes))) {
        c->dead = true;
        return;
    }
    memcpy(c->output, buf, len);
    if (bytes) memcpy(c->output + len, data, bytes);
    c->size = len + bytes;
}

void answer_http(int code, const char *headers, const char *data, size_t n) {
    response(current, code, headers, data, n);
}

static void reject(Conn *c, int code) {
    response(c, code, "Cache-Control: no-store\r\n", NULL, 0);
}

static const char *mime(const char *name) {
    const char *ext = strrchr(name, '.');
    if (!ext) return "application/octet-stream";
    if (!strcmp(ext, ".html")) return "text/html; charset=utf-8";
    if (!strcmp(ext, ".js")) return "application/javascript";
    if (!strcmp(ext, ".css")) return "text/css";
    if (!strcmp(ext, ".svg")) return "image/svg+xml";
    if (!strcmp(ext, ".png")) return "image/png";
    if (!strcmp(ext, ".ico")) return "image/x-icon";
    if (!strcmp(ext, ".webp")) return "image/webp";
    if (!strcmp(ext, ".sh") || !strcmp(ext, ".txt")) return "text/plain; charset=utf-8";
    return "application/octet-stream";
}

// Rattle selects the file. Hold the descriptor so that the temporary SQLite
// backup can be unlinked as soon as the callback returns.
static int file_response(const char *path, const char *type, const char *extra) {
    Conn *c = current;
    int fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW);
    if (fd < 0) return 0;
    struct stat st;
    if (fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_size < 0) {
        close(fd);
        return 0;
    }
    char headers[512];
    snprintf(headers, sizeof headers,
             "Content-Type: %s\r\nX-Content-Type-Options: nosniff\r\n%s", type, extra);
    c->file = fd;
    c->remaining = c->head_only ? 0 : st.st_size;
    response(c, 200, headers, NULL, st.st_size);
    return !c->dead;
}

int serve_backup(const char *path) {
    return file_response(path, "application/octet-stream",
        "Content-Disposition: attachment; filename=\"monitor-r.db\"\r\nCache-Control: no-store\r\n");
}

void static_file(const char *path, int immutable) {
    if (!file_response(path, mime(path), immutable ?
        "Cache-Control: public, max-age=31536000, immutable\r\n" :
        "Cache-Control: no-store, no-transform\r\n")) reject(current, 404);
}

int icon_http(const char *b64, size_t n, int png) {
    unsigned char bytes[22000];
    size_t len = 0;
    if (mbedtls_base64_decode(bytes, sizeof bytes, &len, (const unsigned char *)b64, n) || len < 8)
        return 0;
    if (png ? memcmp(bytes, "\x89PNG\r\n\x1a\n", 8) : memcmp(bytes, "\xff\xd8\xff", 3))
        return 0;
    char headers[256];
    snprintf(headers, sizeof headers, "Content-Type: image/%s\r\nCache-Control: no-store\r\n"
             "Content-Security-Policy: default-src 'none'; sandbox\r\nX-Content-Type-Options: nosniff\r\n",
             png ? "png" : "jpeg");
    answer_http(200, headers, (const char *)bytes, len);
    return 1;
}

static bool retry(void) {
    return errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR;
}

static ssize_t ws_read(wslay_event_context_ptr ws, uint8_t *data, size_t n, int flags, void *arg) {
    (void)flags;
    Conn *c = arg;
    if (c->dead || !c->budget) {
        wslay_event_set_error(ws, WSLAY_ERR_WOULDBLOCK);
        return -1;
    }
    // A client may have sent its first frame in the same read as the upgrade.
    if (c->tail < c->used) {
        if (n > c->used - c->tail) n = c->used - c->tail;
        memcpy(data, c->input + c->tail, n);
        c->tail += n;
        return (ssize_t)n;
    }
    if (n > c->budget) n = c->budget;
    ssize_t got = recv(c->fd, data, n, 0);
    if (got > 0) {
        c->budget -= got;
        return got;
    }
    if (got == 0 || !retry()) c->dead = true;
    wslay_event_set_error(ws, c->dead ? WSLAY_ERR_CALLBACK_FAILURE : WSLAY_ERR_WOULDBLOCK);
    return -1;
}

static ssize_t ws_write(wslay_event_context_ptr ws, const uint8_t *data, size_t n,
                        int flags, void *arg) {
    Conn *c = arg;
    ssize_t sent = send(c->fd, data, n, (flags & WSLAY_MSG_MORE) ? MSG_MORE : 0);
    if (sent < 0)
        wslay_event_set_error(ws, retry() ? WSLAY_ERR_WOULDBLOCK : WSLAY_ERR_CALLBACK_FAILURE);
    return sent;
}

static bool congested(wslay_event_context_ptr ws) {
    return wslay_event_get_queued_msg_length(ws) > MAX_QUEUE ||
           wslay_event_get_queued_msg_count(ws) > 256;
}

static void ws_message(wslay_event_context_ptr ws,
                       const struct wslay_event_on_msg_recv_arg *msg, void *arg) {
    Conn *c = arg;
    if (c->dead) return;
    if (congested(ws) || msg->opcode == WSLAY_BINARY_FRAME) {
        c->dead = true;
    } else if (msg->opcode == WSLAY_TEXT_FRAME) {
        message = msg;
        dispatch(state, c->id, 2);
        message = NULL;
    } else if (msg->opcode == WSLAY_PONG) {
        dispatch(state, c->id, 3);
    }
    // wslay handles fragmentation, UTF-8, masking, ping replies and close frames.
}

static bool has_upgrade(const struct phr_header *h) {
    if (!h) return false;
    size_t i = 0;
    while (i < h->value_len) {
        size_t start = i;
        while (i < h->value_len && h->value[i] != ',') i++;
        size_t end = i++;
        while (start < end && (h->value[start] == ' ' || h->value[start] == '\t')) start++;
        while (start < end && (h->value[end-1] == ' ' || h->value[end-1] == '\t')) end--;
        if (matches(h->value + start, end - start, "upgrade")) return true;
    }
    return false;
}

int accept_ws(void) {
    Conn *c = current;
    const struct phr_header *key = header(request, "Sec-WebSocket-Key");
    const struct phr_header *version = header(request, "Sec-WebSocket-Version");
    unsigned char raw[16], challenge[60], digest[20], accept[29];
    size_t n;
    if (request->minor != 1 || request->body_len || !has_upgrade(header(request, "Connection")) ||
        !version || !matches(version->value, version->value_len, "13") ||
        !key || key->value_len != 24 ||
        mbedtls_base64_decode(raw, sizeof raw, &n, (const unsigned char *)key->value, 24) || n != 16) {
        reject(c, 400);
        return 0;
    }
    memcpy(challenge, key->value, 24);
    memcpy(challenge + 24, "258EAFA5-E914-47DA-95CA-C5AB0DC85B11", 36);
    static const struct wslay_event_callbacks handlers = {
        .recv_callback = ws_read,
        .send_callback = ws_write,
        .on_msg_recv_callback = ws_message,
    };
    wslay_event_context_ptr ws;
    if (mbedtls_sha1(challenge, sizeof challenge, digest) ||
        mbedtls_base64_encode(accept, sizeof accept, &n, digest, sizeof digest) || n != 28 ||
        wslay_event_context_server_init(&ws, &handlers, c)) {
        reject(c, 500);
        return 0;
    }
    c->ws = ws;
    wslay_event_config_set_max_recv_msg_length(ws, MAX_BODY);
    c->output = malloc(256);
    if (!c->output) { c->dead = true; return 0; }
    c->size = snprintf(c->output, 256,
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n"
        "Connection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", accept);
    c->replied = true;
    return 1;
}

void transmit(uint64_t id, int op, const char *data, size_t n) {
    for (size_t i = 0; i < count; i++) {
        Conn *c = clients[i];
        if (c->id != id || !c->ws || c->dead) continue;
        struct wslay_event_msg msg = { (uint8_t)op, (const uint8_t *)data, n };
        if (!op || n > MAX_FRAME || congested(c->ws) ||
            wslay_event_queue_msg(c->ws, &msg)) c->dead = true;
        return;
    }
}

// Keep slices into the receive buffer only for the lifetime of this call.
// The decoder tracks chunk boundaries separately across partial reads.
static void parse_request(Conn *c, size_t previous) {
    Request r = {.count = 96, .query = ""};
    // Once a body spans reads the header terminator precedes the last read.
    int head = phr_parse_request(c->input, c->used, &r.method, &r.method_len, &r.path,
                                 &r.path_len, &r.minor, r.headers, &r.count,
                                 c->headers_complete ? 0 : previous);
    if (head == -2 && c->used < MAX_HEADER) return;
    if (head == -2 || head > MAX_HEADER) return reject(c, 413);
    if (head <= 0 || r.minor > 1 || !r.path_len || *r.path != '/') return reject(c, 400);
    c->headers_complete = true;
    c->head_only = matches(r.method, r.method_len, "HEAD");
    for (size_t i = 0; i < r.count; i++) {
        const struct phr_header *h = r.headers + i;
        if (!h->name) return reject(c, 400);
        for (size_t j = 0; j < i; j++) {
            if (r.headers[j].name_len == h->name_len &&
                !strncasecmp(r.headers[j].name, h->name, h->name_len))
                return reject(c, 400);
        }
    }
    const struct phr_header *host = header(&r, "Host");
    if (r.minor == 1 && (!host || !host->value_len)) return reject(c, 400);
    const struct phr_header *length = header(&r, "Content-Length");
    const struct phr_header *encoding = header(&r, "Transfer-Encoding");
    r.body = c->input + head;
    if (encoding) {
        if (length || !matches(encoding->value, encoding->value_len, "chunked"))
            return reject(c, 400);
        c->decoder.consume_trailer = 1;
        size_t bytes = c->used - head - c->decoded;
        ssize_t result = phr_decode_chunked(&c->decoder, c->input + head + c->decoded, &bytes);
        c->decoded += bytes;
        if (c->decoded > MAX_BODY) return reject(c, 413);
        if (result == -1) return reject(c, 400);
        c->used = head + c->decoded;
        if (result == -2) return;
        r.body_len = c->decoded;
    } else if (length) {
        if (!length->value_len) return reject(c, 400);
        for (size_t i = 0; i < length->value_len; i++) {
            unsigned digit = (unsigned)(length->value[i] - '0');
            if (digit > 9) return reject(c, 400);
            r.body_len = r.body_len * 10 + digit;
            if (r.body_len > MAX_BODY) return reject(c, 413);
        }
        if (c->used < head + r.body_len) return;
    }
    const char *q = memchr(r.path, '?', r.path_len);
    if (q) {
        r.query = q + 1;
        r.query_len = r.path + r.path_len - r.query;
        r.path_len = q - r.path;
    }
    c->tail = head + r.body_len;
    current = c;
    request = &r;
    dispatch(state, c->id, 1);
    request = NULL;
    current = NULL;
    if (!c->replied) reject(c, 500);
}

static void read_http(Conn *c) {
    // Allow for chunk framing after a maximum-size request body.
    if (c->used == c->capacity) {
        size_t max = MAX_HEADER + MAX_BODY + 4096;
        if (c->capacity == max) return reject(c, 413);
        size_t cap = c->capacity ? 2 * c->capacity : 2048;
        if (cap > max) cap = max;
        char *p = realloc(c->input, cap);
        if (!p) { c->dead = true; return; }
        c->input = p;
        c->capacity = cap;
    }
    size_t previous = c->used;
    ssize_t n = recv(c->fd, c->input + previous, c->capacity - previous, 0);
    if (n <= 0) {
        if (!n || !retry()) c->dead = true;
        return;
    }
    c->used += n;
    parse_request(c, previous);
    if (c->replied && (!c->ws || c->tail == c->used)) {
        free(c->input);
        c->input = NULL;
    }
}

static bool writable(const Conn *c) {
    return c->output || c->remaining || (c->ws && wslay_event_want_write(c->ws));
}

static void flush_client(Conn *c) {
    if (c->output) {
        ssize_t n = send(c->fd, c->output + c->sent, c->size - c->sent, 0);
        if (n < 0) { c->dead = !retry(); return; }
        c->sent += n;
        if (c->sent < c->size) return;
        free(c->output);
        c->output = NULL;
    }
    if (c->remaining) {
        size_t amount = c->remaining > 262144 ? 262144 : (size_t)c->remaining;
        ssize_t n = sendfile(c->fd, c->file, NULL, amount);
        if (n < 0) { c->dead = !retry(); return; }
        c->remaining -= n;
        if (n && c->remaining) return;
    }
    if (!c->ws || wslay_event_send(c->ws) < 0 || wslay_event_get_close_sent(c->ws))
        c->dead = true;
}

static void process(Conn *c, short events, uint64_t now) {
    if (c->dead || (events & (POLLERR | POLLNVAL | POLLHUP)) ||
        (!c->ws && now - c->started > 30000)) {
        c->dead = true;
        return;
    }
    if (!c->replied && (events & POLLIN)) read_http(c);
    if (!c->dead && c->ws && ((events & POLLIN) || c->tail < c->used)) {
        c->budget = MAX_BODY;
        if (wslay_event_recv(c->ws) < 0) c->dead = true;
        if (c->input && c->tail == c->used) {
            free(c->input);
            c->input = NULL;
        }
    }
    if (!c->dead && events && writable(c)) flush_client(c);
}

static void release(size_t i) {
    Conn *c = clients[i];
    clients[i] = clients[--count];
    if (c->ws) {
        dispatch(state, c->id, 4);
        wslay_event_context_free(c->ws);
    }
    if (c->file >= 0) close(c->file);
    close(c->fd);
    free(c->input);
    free(c->output);
    free(c);
}

static void accept_one(void) {
    int fd = accept4(listener, NULL, NULL, SOCK_NONBLOCK | SOCK_CLOEXEC);
    if (fd < 0) return;
    Conn *c = calloc(1, sizeof *c);
    if (!c) { close(fd); return; }
    int one = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
    c->fd = fd;
    c->file = -1;
    c->started = milliseconds();
    c->id = ++serial;
    clients[count++] = c;
}

int next_io(int ms) {
    struct pollfd fds[MAX_CLIENTS + 1];
    fds[0] = (struct pollfd){count < MAX_CLIENTS ? listener : -1, POLLIN, 0};
    for (size_t i = 0; i < count; i++) {
        Conn *c = clients[i];
        short events = (!c->replied || (c->ws && wslay_event_want_read(c->ws))) ? POLLIN : 0;
        if (writable(c)) events |= POLLOUT;
        if (c->dead) ms = 0;
        fds[i+1] = (struct pollfd){c->fd, events, 0};
    }
    if (poll(fds, count+1, ms) < 0) return errno == EINTR && !stopping;
    uint64_t now = milliseconds();
    // Descending order keeps the poll snapshot valid when removing a client.
    for (size_t i = count; i > 0; i--) {
        Conn *c = clients[i-1];
        process(c, fds[i].revents, now);
        if (c->dead) release(i-1);
    }
    if (fds[0].revents & POLLIN) accept_one();
    return !stopping;
}

static void stop(int sig) { (void)sig; stopping = 1; }

// 'start_io' receives a one-cell function descriptor from Danger 0.1.29.
int start_io(const char *url, void *ctx, const Event *fn) {
    if (strncmp(url, "http://", 7)) return 0;
    const char *host = url + 7, *colon = strrchr(host, ':');
    if (!colon || !colon[1] || strspn(colon+1, "0123456789") != strlen(colon+1)) return 0;
    unsigned long port = strtoul(colon+1, NULL, 10);
    if (!port || port > 65535 || colon == host) return 0;
    const char *end = colon;
    if (host[0] == '[' && end[-1] == ']') { host++; end--; }
    char ip[INET6_ADDRSTRLEN];
    if (end <= host || (size_t)(end-host) >= sizeof ip) return 0;
    memcpy(ip, host, end-host);
    ip[end-host] = 0;
    if (!strcmp(ip, "localhost")) strcpy(ip, "127.0.0.1");
    int family = strchr(ip, ':') ? AF_INET6 : AF_INET;
    struct sockaddr_in a4 = {.sin_family = AF_INET, .sin_port = htons((uint16_t)port)};
    struct sockaddr_in6 a6 = {.sin6_family = AF_INET6, .sin6_port = htons((uint16_t)port)};
    bool v6 = family == AF_INET6;
    if (inet_pton(family, ip, v6 ? (void *)&a6.sin6_addr : (void *)&a4.sin_addr) != 1) return 0;
    listener = socket(family, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (listener < 0) return 0;
    int one = 1;
    setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
    if (bind(listener, v6 ? (struct sockaddr *)&a6 : (struct sockaddr *)&a4,
             v6 ? sizeof a6 : sizeof a4) || listen(listener, 128)) {
        close(listener);
        return 0;
    }
    signal(SIGTERM, stop);
    signal(SIGINT, stop);
    signal(SIGPIPE, SIG_IGN);
    state = ctx;
    dispatch = *fn;
    return 1;
}

void end_io(void) {
    close(listener);
    while (count) release(count-1);
    close_database();
}
