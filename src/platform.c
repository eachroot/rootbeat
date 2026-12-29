// Thin C ABI for Linux and Mbed TLS 3.6.  Protocol, sampling and scheduling live in .rt.
// The reporting thread owns the single stream. Probe threads only use dial() and clock_ms().
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <ifaddrs.h>
#include <linux/netlink.h>
#include <linux/rtnetlink.h>
#include <netdb.h>
#include <net/if.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/random.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <sys/time.h>
#include <sys/utsname.h>
#include <time.h>
#include <unistd.h>
#include <mbedtls/base64.h>
#include <mbedtls/ctr_drbg.h>
#include <mbedtls/entropy.h>
#include <mbedtls/net_sockets.h>
#include <mbedtls/sha1.h>
#include <mbedtls/ssl.h>

uint64_t clock_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

// An unchanged jail only costs two metadata reads. The Agent never opens
// Fail2Ban's control socket. Both files live in a root-owned runtime directory.
uint64_t ban_revision(void) {
    struct stat st;
    time_t now = time(NULL);
    if (lstat("/run/rootbeat-fail2ban/ok", &st) || st.st_uid ||
        !S_ISREG(st.st_mode) || st.st_mtime > now + 5 || st.st_mtime < now - 135 ||
        lstat("/run/rootbeat-fail2ban/bans", &st) || st.st_uid ||
        !S_ISREG(st.st_mode) || (st.st_mode & 0027) || st.st_size > 1048576)
        return 0;
    return (uint64_t)st.st_mtim.tv_sec * 1000000000 + st.st_mtim.tv_nsec;
}

int ban_address(const char *s) {
    unsigned char buf[16];
    return inet_pton(AF_INET, s, buf) == 1 || inet_pton(AF_INET6, s, buf) == 1;
}
int64_t ban_time(const char *s) {
    struct tm t = {.tm_isdst = -1};
    char *end = strptime(s, "%Y-%m-%d %H:%M:%S", &t);
    if (!end || *end) return 0;
    time_t at = mktime(&t);
    return at > 0 ? at : 0;
}
int entropy_bytes(unsigned char *b, size_t n) {
    return getrandom(b, n, 0) == (ssize_t)n ? 0 : -1;
}
// RFC 6455 section 4.2.2, output buffers are 25 and 29 bytes including NUL.
int upgrade_keys(unsigned char *key, unsigned char *accept) {
    unsigned char r[16], challenge[60], sum[20];
    size_t n;
    if (entropy_bytes(r, sizeof r) || mbedtls_base64_encode(key,25,&n,r,16) || n!=24) return -1;
    memcpy(challenge,key,24);
    memcpy(challenge+24,"258EAFA5-E914-47DA-95CA-C5AB0DC85B11",36);
    return mbedtls_sha1(challenge,60,sum) || mbedtls_base64_encode(accept,29,&n,sum,20) || n!=28 ? -1:0;
}

static int dial(const char *host, const char *service, int timeout, int *rtt) {
    struct addrinfo hints={.ai_socktype=SOCK_STREAM, .ai_flags=AI_NUMERICSERV}, *list=NULL;
    uint64_t begin=clock_ms();
    if (getaddrinfo(host,service,&hints,&list)) return -1;
    int fd=-1, count=0;
    if (rtt && clock_ms()-begin>900) { freeaddrinfo(list); return -2; }
    for (struct addrinfo *p=list;p && count++<(rtt?3:5);p=p->ai_next) {
        fd=socket(p->ai_family,SOCK_STREAM|SOCK_NONBLOCK|SOCK_CLOEXEC,0);
        if (fd<0) continue;
        uint64_t start=clock_ms();
        int ok=connect(fd,p->ai_addr,p->ai_addrlen)==0;
        if (!ok && errno==EINPROGRESS) {
            struct pollfd q={.fd=fd,.events=POLLOUT};
            int err=0; socklen_t n=sizeof err;
            ok=poll(&q,1,timeout)>0 && !getsockopt(fd,SOL_SOCKET,SO_ERROR,&err,&n) && !err;
        }
        if (ok && fcntl(fd,F_SETFL,0)==0) {
            if (rtt) *rtt=(int)(clock_ms()-start);
            break;
        }
        close(fd); fd=-1;
    }
    freeaddrinfo(list);
    return fd;
}
int tcp_latency(const char *host,const char *port) {
    int ms=-1, fd=dial(host,port,900,&ms);
    if (fd<0) return fd;
    close(fd);
    return ms;
}

static struct {
    mbedtls_net_context fd;
    int tls;
    mbedtls_ssl_context ssl;
    mbedtls_ssl_config conf;
    mbedtls_ctr_drbg_context rng;
    mbedtls_entropy_context entropy;
} io = {.fd={.fd=-1}};

void stream_close(void) {
    if (io.fd.fd>=0) mbedtls_net_free(&io.fd);
    if (!io.tls) return;
    mbedtls_ssl_free(&io.ssl);
    mbedtls_ssl_config_free(&io.conf);
    mbedtls_ctr_drbg_free(&io.rng);
    mbedtls_entropy_free(&io.entropy);
    io.tls=0;
}
int stream_open(const char *host, const char *port, int tls, const char *ca) {
    stream_close();
    io.fd.fd=dial(host,port,5000,NULL);
    if (io.fd.fd<0) return -1;
    struct timeval tv={.tv_sec=12};
    if (setsockopt(io.fd.fd,SOL_SOCKET,SO_RCVTIMEO,&tv,sizeof tv) ||
        setsockopt(io.fd.fd,SOL_SOCKET,SO_SNDTIMEO,&tv,sizeof tv)) {stream_close();return -1;}
    if (!tls) return 0;
    io.tls=1;
    mbedtls_x509_crt roots;
    mbedtls_x509_crt_init(&roots);
    mbedtls_ssl_init(&io.ssl);
    mbedtls_ssl_config_init(&io.conf);
    mbedtls_ctr_drbg_init(&io.rng);
    mbedtls_entropy_init(&io.entropy);
    int rc=mbedtls_x509_crt_parse_file(&roots,ca);
    if (rc<0) goto done;
    if ((rc=mbedtls_ctr_drbg_seed(&io.rng,mbedtls_entropy_func,&io.entropy,NULL,0)) ||
        (rc=mbedtls_ssl_config_defaults(&io.conf,MBEDTLS_SSL_IS_CLIENT,MBEDTLS_SSL_TRANSPORT_STREAM,MBEDTLS_SSL_PRESET_DEFAULT))) goto done;
    mbedtls_ssl_conf_authmode(&io.conf,MBEDTLS_SSL_VERIFY_REQUIRED);
    mbedtls_ssl_conf_rng(&io.conf,mbedtls_ctr_drbg_random,&io.rng);
    mbedtls_ssl_conf_ca_chain(&io.conf,&roots,NULL);
#ifdef MBEDTLS_SSL_RENEGOTIATION
    mbedtls_ssl_conf_renegotiation(&io.conf,MBEDTLS_SSL_RENEGOTIATION_DISABLED);
#endif
    if ((rc=mbedtls_ssl_setup(&io.ssl,&io.conf)) || (rc=mbedtls_ssl_set_hostname(&io.ssl,host))) goto done;
    mbedtls_ssl_set_bio(&io.ssl,&io.fd,mbedtls_net_send,mbedtls_net_recv,NULL);
    rc=mbedtls_ssl_handshake(&io.ssl);
    if (!rc && mbedtls_ssl_get_verify_result(&io.ssl)) rc=-2;
done:
    // No renegotiation. Re-read the trust store on the next fresh connection.
    mbedtls_ssl_conf_ca_chain(&io.conf,NULL,NULL);
    mbedtls_x509_crt_free(&roots);
    if (rc) stream_close();
    return rc;
}
int stream_read(unsigned char *buf,size_t len,int timeout) {
    uint64_t end=clock_ms()+(unsigned)timeout;
    for (;;) {
        if (!io.tls || !mbedtls_ssl_check_pending(&io.ssl)) {
            struct pollfd p={.fd=io.fd.fd,.events=POLLIN};
            uint64_t t=clock_ms();
            int n=poll(&p,1,t>=end?0:(int)(end-t));
            if (!n) return -2;
            if (n<0) {if(errno==EINTR) continue;return -1;}
        }
        int got=io.tls?mbedtls_ssl_read(&io.ssl,buf,len):mbedtls_net_recv(&io.fd,buf,len);
        if (got==MBEDTLS_ERR_SSL_WANT_READ || got==MBEDTLS_ERR_SSL_WANT_WRITE) {
            if (clock_ms()>=end) return -2;
            continue;
        }
#ifdef MBEDTLS_ERR_SSL_RECEIVED_NEW_SESSION_TICKET
        if (got==MBEDTLS_ERR_SSL_RECEIVED_NEW_SESSION_TICKET) continue;
#endif
        return got>0?got:-1;
    }
}
int stream_write(const unsigned char *data,size_t len) {
    while (len) {
        int n=io.tls?mbedtls_ssl_write(&io.ssl,data,len):mbedtls_net_send(&io.fd,data,len);
        if (n<=0) return -1;
        data+=n; len-=(size_t)n;
    }
    return 0;
}
// Called only by the sampling thread. Watch topology, not counters. If the
// kernel denies either watch, rescan just that part on every sample.
int topology_changes(void) {
    static int mounts=-2, links=-2;
    int changed=0;
    if (mounts==-2) mounts=open("/proc/self/mounts",O_RDONLY|O_CLOEXEC);
    struct pollfd p={.fd=mounts,.events=POLLPRI};
    if (mounts<0 || poll(&p,1,0)!=0) changed|=1;
    if (links==-2) {
        links=socket(AF_NETLINK,SOCK_RAW|SOCK_CLOEXEC|SOCK_NONBLOCK,NETLINK_ROUTE);
        struct sockaddr_nl addr={.nl_family=AF_NETLINK,.nl_groups=RTMGRP_LINK};
        if (links>=0 && bind(links,(struct sockaddr *)&addr,sizeof addr)<0) {
            close(links);
            links=-1;
        }
    }
    if (links<0) return changed|2;
    // ENOBUFS or another read error also forces a refresh. Bound work on
    // machines which continually create and destroy virtual interfaces.
    for (int i=0;i<32;i++) {
        char byte;
        ssize_t n=recv(links,&byte,1,MSG_TRUNC|MSG_DONTWAIT);
        if (n<0 && errno==EAGAIN) break;
        changed|=2;
        if (n<=0) break;
    }
    return changed;
}
int volume(const char *path, uint64_t *out) {
    struct statvfs v;
    if (statvfs(path,&v) || !v.f_blocks || v.f_blocks<v.f_bfree) return -1;
    out[0]=v.f_blocks*v.f_frsize;
    out[1]=(v.f_blocks-v.f_bfree)*v.f_frsize;
    return 0;
}
uint64_t proc_count(void) {
    DIR *d=opendir("/proc"); if(!d) return 0;
    uint64_t n=0;
    struct dirent *e;
    while ((e=readdir(d))) if(e->d_name[0]>='0' && e->d_name[0]<='9') ++n;
    closedir(d);
    return n;
}
int host_arch(char *s,size_t cap) {
    struct utsname u;
    if (uname(&u)) return 0;
    return snprintf(s,cap,"%s",u.machine);
}
int host_addrs(char *s,size_t cap) {
    struct ifaddrs *list;
    if (getifaddrs(&list)) return 0;
    size_t n=0;
    for(struct ifaddrs *p=list;p;p=p->ifa_next) {
        if (!p->ifa_addr || !(p->ifa_flags & IFF_UP)) continue;
        int f=p->ifa_addr->sa_family;
        char addr[INET6_ADDRSTRLEN];
        if(f!=AF_INET && f!=AF_INET6) continue;
        const void *src=f==AF_INET?(void*)&((struct sockaddr_in*)p->ifa_addr)->sin_addr:(void*)&((struct sockaddr_in6*)p->ifa_addr)->sin6_addr;
        if(!inet_ntop(f,src,addr,sizeof addr)) continue;
        int z=snprintf(s+n,cap-n,"%s %s\n",p->ifa_name,addr);
        if(z<0 || (size_t)z>=cap-n) break;
        n+=z;
    }
    freeifaddrs(list);
    return (int)n;
}
