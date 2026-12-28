# Only the Monitor homepage gets the card. Leave admin, APIs and WebSockets alone.
location = / {
    proxy_pass $monitor_r_hub;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Accept-Encoding "";
    proxy_set_header If-Modified-Since "";
    proxy_set_header If-None-Match "";
    proxy_set_header Range "";
    proxy_set_header If-Range "";
    proxy_hide_header ETag;
    sub_filter '</body>' '<script defer src="/monitor-ssh/card.js"></script></body>';
}

location = /monitor-ssh/card.js {
    alias /etc/nginx/conf.d/monitor-r-ui/card.js;
    types { }
    default_type application/javascript;
    add_header Cache-Control "no-store" always;
    add_header X-Content-Type-Options nosniff always;
}

location = /monitor-ssh/card.css {
    alias /etc/nginx/conf.d/monitor-r-ui/card.css;
    types { }
    default_type text/css;
    add_header Cache-Control "no-store" always;
    add_header X-Content-Type-Options nosniff always;
}

# Enforce the Rattle Hub's public_page flag, including when it is turned off.
location = /_monitor_ssh_preview {
    include /etc/nginx/conf.d/monitor-r-ui/auth.inc;
    proxy_pass $monitor_r_hub/api/themes/emerald/config;
}

# This GET requires a Rattle admin session. /api/me returns 200 even for guests.
location = /_monitor_ssh_auth {
    include /etc/nginx/conf.d/monitor-r-ui/auth.inc;
    proxy_pass $monitor_r_hub/api/ping-tasks;
}

location = /api/ssh-bans/preview {
    auth_request /_monitor_ssh_preview;
    alias /var/lib/monitor-r/ssh-state/preview.json;
    include /etc/nginx/conf.d/monitor-r-ui/nocache.inc;
}

location = /api/ssh-bans/full {
    if ($cookie_monitor_session = "") { return 401; }
    if ($http_sec_fetch_site ~* "^(same-site|cross-site)$") { return 403; }
    set $monitor_origin "https://$http_host";
    if ($http_origin = "") { set $monitor_origin ""; }
    if ($http_origin != $monitor_origin) { return 403; }
    auth_request /_monitor_ssh_auth;
    alias /var/lib/monitor-r/ssh-state/full.json;
    include /etc/nginx/conf.d/monitor-r-ui/nocache.inc;
}

location ^~ /monitor-ssh/ { return 404; }
location ^~ /api/ssh-bans/ { return 404; }
