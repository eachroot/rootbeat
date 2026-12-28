limit_except GET { deny all; }
types { }
default_type application/json;
add_header Cache-Control "private, no-store, max-age=0" always;
add_header Vary "Cookie, Sec-Fetch-Site, Origin" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Cross-Origin-Resource-Policy "same-origin" always;
etag off;
if_modified_since off;
max_ranges 0;
open_file_cache off;
