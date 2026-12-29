// Single-threaded SQLite and credential bridge. Routing lives in Rattle.
#include "sqlite3.h"
#include "argon2.h"
#include "mbedtls/sha256.h"
#include <arpa/inet.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/random.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

int serve_backup(const char *path);

static sqlite3 *db;
// Fixed statements on the telemetry path. No user input is part of SQL.
static sqlite3_stmt *cached[9];
static int reuse;

// Never accept pre-masked labels from an Agent. SQL NULL rejects malformed
// input, including strings with an embedded NUL or a zone identifier.
static void mask_ip(sqlite3_context *c,int argc,sqlite3_value **args) {
    (void)argc;
    const char *s=(const char *)sqlite3_value_text(args[0]);
    if(!s || sqlite3_value_bytes(args[0])>45 ||
       (int)strlen(s)!=sqlite3_value_bytes(args[0])) return;
    struct in6_addr addr;
    unsigned char *p=addr.s6_addr;
    char label[32];
    if(inet_pton(AF_INET6,s,&addr)==1) {
        if(IN6_IS_ADDR_V4MAPPED(&addr)) p+=12;
        else {
            snprintf(label,sizeof label,"%x:%x:*",(p[0]<<8)|p[1],(p[2]<<8)|p[3]);
            sqlite3_result_text(c,label,-1,SQLITE_TRANSIENT);
            return;
        }
    } else if(inet_pton(AF_INET,s,p)!=1) return;
    snprintf(label,sizeof label,"%u.%u.*.*",p[0],p[1]);
    sqlite3_result_text(c,label,-1,SQLITE_TRANSIENT);
}

void close_database(void) {
    for(size_t i=0;i<sizeof cached/sizeof *cached;i++) sqlite3_finalize(cached[i]);
    sqlite3_close(db);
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
    if(sqlite3_create_function(db,"mask_ip",1,SQLITE_UTF8|SQLITE_DETERMINISTIC|SQLITE_INNOCUOUS,NULL,mask_ip,NULL,NULL)) return 0;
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
        const char *out=(const char *)sqlite3_column_text(stmt,0);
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
    char path[]="/tmp/rootbeat-hub-XXXXXX";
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
    int sent=!rc && serve_backup(path);
    unlink(path);
    return sent;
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
