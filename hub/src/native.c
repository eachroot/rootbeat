// Single-threaded FFI for system and bundled libraries. Routing and monitoring live in .rt.
#include "mongoose.h"
#include "sqlite3.h"
#include "argon2.h"
#include "mbedtls/sha256.h"
#include "mbedtls/base64.h"
#include <signal.h>
#include <sys/random.h>
#include <sys/stat.h>

static sqlite3 *db;
// Fixed statements on the telemetry path. No user input is part of SQL.
static sqlite3_stmt *cached[9];
static int reuse;
static struct mg_mgr mgr;
static volatile sig_atomic_t stopping;
static struct mg_connection *current;
static struct mg_http_message *http;
static int serving_file;
static struct mg_ws_message *ws;
static const char *out;
static void (*dispatch)(void *, uint64_t, int);
static void *ctx;
static unsigned connections;
static void stop(int sig) { (void)sig; stopping=1; }

static void on_event(struct mg_connection *c, int event, void *arg) {
    if(!c->is_accepted) return;
    if(event==MG_EV_ACCEPT) {
        uint64_t now=mg_millis();
        memcpy(c->data,&now,sizeof now);
        if (++connections>512) c->is_closing=1;
    } else if(event==MG_EV_POLL && !c->is_websocket) {
        uint64_t start;
        memcpy(&start,c->data,sizeof start);
        if (mg_millis()-start>30000) c->is_closing=1;
    } else if(event==MG_EV_HTTP_MSG) {
        if(c->is_closing||c->is_draining) return;
        current=c;
        serving_file=0;
        http=arg;
        if(http->body.len>65536 || http->head.len>16384) {
            mg_http_reply(c,413,"","request too large");
        } else {
            dispatch(ctx,c->id,1);
        }
        if(!c->is_websocket && !serving_file) c->is_draining=1;
        current=NULL;
        http=NULL;
    } else if(event==MG_EV_WS_MSG) {
        ws=arg;
        if ((ws->flags&15)!=WEBSOCKET_OP_TEXT || ws->data.len>65536) c->is_closing=1;
        else dispatch(ctx,c->id,2);
        ws=NULL;
    } else if(event==MG_EV_WS_CTL) {
        struct mg_ws_message *ctl=arg;
        if((ctl->flags&15)==WEBSOCKET_OP_PONG) dispatch(ctx,c->id,3);
    } else if(event==MG_EV_CLOSE) {
        if(connections) --connections;
        dispatch(ctx,c->id,4);
    }
}
// Danger 0.1.29 lowers an extern fn item to a pointer to a one-cell
// function descriptor (see the emitted LLVM constant), on both targets.
typedef void (*event_fn)(void *,uint64_t,int);
int start_io(const char *url,void *state,const event_fn *fn) {
    signal(SIGTERM,stop); signal(SIGINT,stop); signal(SIGPIPE,SIG_IGN);
    ctx=state; dispatch=*fn;
    mg_mgr_init(&mgr);
    return mg_http_listen(&mgr,url,on_event,NULL)!=NULL;
}
int next_io(int ms) { mg_mgr_poll(&mgr,ms); return stopping==0; }
uint64_t milliseconds(void) { return mg_millis(); }
int64_t seconds_now(void) { return (int64_t)time(NULL); }
void end_io(void) {
    mg_mgr_free(&mgr);
    for(size_t i=0;i<sizeof cached/sizeof *cached;i++) sqlite3_finalize(cached[i]);
    sqlite3_close(db);
}

const char *http_part(const char *name, size_t *len) {
    struct mg_str *s=NULL;
    if(*name=='w' && ws) s=&ws->data;
    else if(http) {
        if(*name=='@') {
            switch(name[1]) {
                case 'm': s=&http->method;break;
                case 'u': s=&http->uri;break;
                case 'b': s=&http->body;break;
                case 'q': s=&http->query;break;
            }
        } else s=mg_http_get_header(http,name);
    }
    if(!s||!s->buf) { *len=0;return ""; }
    *len=s->len;
    return s->buf;
}
void answer_http(int status,const char *headers,const char *data,size_t n) {
    mg_http_reply(current,status,headers,"%.*s",(int)n,data);
}
void static_file(const char *name,int immutable) {
    const char *base=strrchr(name,'/');
    const int binary=base && strncmp(base+1,"monitor-r-linux-",16)==0;
    struct mg_http_serve_opts opts={
        .mime_types=binary ? "*=application/octet-stream" :
            "sh=text/plain,js=application/javascript,svg=image/svg+xml",
        .extra_headers=immutable ?
            "Cache-Control: public, max-age=31536000, immutable\r\nX-Content-Type-Options: nosniff\r\n" :
            "Cache-Control: no-store, no-transform\r\nX-Content-Type-Options: nosniff\r\n"
    };
    serving_file=1;
    mg_http_serve_file(current,http,name,&opts);
}
int icon_http(const char *b64, size_t n, int png) {
    unsigned char bytes[22000]; size_t len=0;
    if(mbedtls_base64_decode(bytes,sizeof bytes,&len,(const unsigned char *)b64,n) || len<8) return 0;
    if(png ? memcmp(bytes,"\x89PNG\r\n\x1a\n",8) : memcmp(bytes,"\xff\xd8\xff",3)) return 0;
    mg_printf(current,"HTTP/1.1 200 OK\r\nContent-Length: %lu\r\nContent-Type: image/%s\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'; sandbox\r\nX-Content-Type-Options: nosniff\r\n\r\n",
        (unsigned long)len,png?"png":"jpeg");
    mg_send(current,bytes,len);
    return 1;
}
int accept_ws(void) {
    mg_ws_upgrade(current,http,NULL);
    return current->is_websocket;
}
void transmit(uint64_t id,int op,const char *data,size_t n) {
    for(struct mg_connection *p=mgr.conns;p;p=p->next) {
        if(p->id!=id || !p->is_websocket) continue;
        if(op==0 || p->send.len>1024*1024 || n>4*1024*1024) p->is_closing=1;
        else if(!p->is_closing && !mg_ws_send(p,data,n,op)) p->is_closing=1;
        return;
    }
}
// SQLite calls on the single event-loop thread. Only use installed IANA zones.
static void zone_seconds(sqlite3_context *c,int argc,sqlite3_value **args) {
    (void)argc;
    const char *zone=(const char*)sqlite3_value_text(args[0]);
    if(!zone||!*zone||!strcmp(zone,"UTC")) { sqlite3_result_int(c,0); return; }
    if(strlen(zone)>96||zone[0]=='/'||strstr(zone,"..")||
       strspn(zone,"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_+-/0123456789")!=strlen(zone)) {
        sqlite3_result_null(c); return;
    }
    char file[144];
    snprintf(file,sizeof file,"/usr/share/zoneinfo/%s",zone);
    struct stat st;
    if(stat(file,&st)||!S_ISREG(st.st_mode)){sqlite3_result_null(c); return;}
    time_t t=(time_t)sqlite3_value_int64(args[1]);
    struct tm local;
    if(setenv("TZ",file,1)||!localtime_r(&t,&local)) {sqlite3_result_null(c);return;}
    sqlite3_result_int(c,(int)local.tm_gmtoff);
}
int db_open(const char *path) {
    umask(0077);
    if(sqlite3_open_v2(path,&db,SQLITE_OPEN_READWRITE|SQLITE_OPEN_CREATE|SQLITE_OPEN_NOFOLLOW,NULL)) return 0;
    sqlite3_db_config(db,SQLITE_DBCONFIG_DEFENSIVE,1,NULL);
    // Smaller initial slab for short-lived statement allocations. SQLite can
    // still allocate larger objects on its heap or grow the page cache.
    sqlite3_db_config(db,SQLITE_DBCONFIG_LOOKASIDE,NULL,512,24);
    if(sqlite3_create_function(db,"zone_seconds",2,SQLITE_UTF8|SQLITE_INNOCUOUS,NULL,zone_seconds,NULL,NULL)) return 0;
    sqlite3_limit(db,SQLITE_LIMIT_LENGTH,8*1024*1024);
    sqlite3_busy_timeout(db,1000);
    return 1;
}
// Only compile-time SQL is passed to this entry point.
int db_script(const char *sql) {
    int status=sqlite3_exec(db,sql,NULL,NULL,NULL);
    if(status) fprintf(stderr,"SQLite script error %d: %s\n",status,sqlite3_errmsg(db));
    return !status;
}
static sqlite3_stmt *stmt;
// All values are bound, never formatted into SQL. The one returned cell is
// borrowed until db_finish. Rattle makes its own copy immediately.
const char *db_run(const char *sql,const char **args,int count,size_t *len,int slot) {
    *len=0;
    reuse=slot>0 && (size_t)slot<=sizeof cached/sizeof *cached;
    stmt=reuse ? cached[slot-1] : NULL;
    int rc=SQLITE_OK;
    if(!stmt){
        rc=sqlite3_prepare_v3(db,sql,-1,reuse ? SQLITE_PREPARE_PERSISTENT : 0,&stmt,NULL);
        if(reuse && rc==SQLITE_OK) cached[slot-1]=stmt;
    } else if(strcmp(sqlite3_sql(stmt),sql)!=0){
        return NULL;
    }
    if(rc!=SQLITE_OK || !stmt || sqlite3_bind_parameter_count(stmt)!=count) goto error;
    for(int i=0;i<count;i++){
        rc=sqlite3_bind_text(stmt,i+1,args[i],-1,SQLITE_TRANSIENT);
        if(rc!=SQLITE_OK) goto error;
    }
    rc=sqlite3_step(stmt);
    if(rc==SQLITE_DONE) return "";
    if(rc==SQLITE_ROW) {
        out=(const char *)sqlite3_column_text(stmt,0);
        *len=(size_t)sqlite3_column_bytes(stmt,0);
        return out ? out:"";
    }
error:
    if(rc==SQLITE_ERROR || rc==SQLITE_OK)
        fprintf(stderr,"SQLite statement error %d at %d: %.96s\n",rc,sqlite3_error_offset(db),sqlite3_errmsg(db));
    return NULL;
}
int db_finish(void) {
    int rc;
    if(reuse && stmt){
        rc=sqlite3_reset(stmt);
        sqlite3_clear_bindings(stmt);
    } else rc=sqlite3_finalize(stmt);
    stmt=NULL;
    return rc==SQLITE_OK;
}
void db_uncache(int slot) {
    if (slot<=0 || (size_t)slot>sizeof cached/sizeof *cached || stmt) return;
    sqlite3_finalize(cached[slot-1]);
    cached[slot-1]=NULL;
}
int backup_db(void) {
    char path[]="/tmp/monitor-r-XXXXXX";
    int fd=mkstemp(path);
    if(fd<0) return 0;
    close(fd);
    sqlite3 *dst=NULL;
    int rc=sqlite3_open(path,&dst);
    if(!rc){
        sqlite3_backup *b=sqlite3_backup_init(dst,"main",db,"main");
        if(b){
            rc=sqlite3_backup_step(b,-1)==SQLITE_DONE?0:1;
            if(sqlite3_backup_finish(b)) rc=1;
        } else rc=1;
    }
    sqlite3_close(dst);
    if(!rc) {
        struct mg_http_serve_opts opts={.mime_types="*=application/octet-stream",
            .extra_headers="Content-Disposition: attachment; filename=\"monitor-r.db\"\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"};
        serving_file=1;
        mg_http_serve_file(current,http,path,&opts);
    }
    unlink(path);
    return !rc;
}
int rand_hex(const char *data,size_t len,char *hex) {
    unsigned char bytes[32];
    if(!data) {
        if(getrandom(bytes,sizeof bytes,0)!=(ssize_t)sizeof bytes) return 0;
    } else if(mbedtls_sha256((const unsigned char*)data,len,bytes,0)) return 0;
    for(size_t i=0;i<sizeof bytes;i++) {
        hex[i*2]="0123456789abcdef"[bytes[i]>>4];
        hex[i*2+1]="0123456789abcdef"[bytes[i]&15];
    }
    return 1;
}
int password_op(const char *password,size_t len,const char *encoded,char *outbuf) {
    if(len>1024||len==0) return 0;
    if(encoded) return argon2id_verify(encoded,password,len)==ARGON2_OK;
    unsigned char salt[16];
    if(getrandom(salt,16,0)!=16) return 0;
    return argon2id_hash_encoded(2,19456,1,password,len,salt,16,32,outbuf,192)==ARGON2_OK;
}
