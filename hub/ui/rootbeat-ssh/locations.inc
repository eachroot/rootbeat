# Only the RootBeat homepage gets the card. Leave admin, APIs and WebSockets alone.
location = / {
    proxy_pass $rootbeat_hub;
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
    sub_filter '</body>' '<script defer src="/rootbeat-ssh/card.js"></script></body>';
}

location = /rootbeat-ssh/card.js {
    alias /etc/nginx/conf.d/rootbeat-ui/card.js;
    types { }
    default_type application/javascript;
    add_header Cache-Control "no-store" always;
    add_header X-Content-Type-Options nosniff always;
}

location = /rootbeat-ssh/card.css {
    alias /etc/nginx/conf.d/rootbeat-ui/card.css;
    types { }
    default_type text/css;
    add_header Cache-Control "no-store" always;
    add_header X-Content-Type-Options nosniff always;
}

# Enforce the RootBeat Hub's public_page flag, including when it is turned off.
location = /_rootbeat_ssh_preview {
    include /etc/nginx/conf.d/rootbeat-ui/auth.inc;
    proxy_pass $rootbeat_hub/api/themes/emerald/config;
}

# This GET requires a Rattle admin session. /api/me returns 200 even for guests.
location = /_rootbeat_ssh_auth {
    include /etc/nginx/conf.d/rootbeat-ui/auth.inc;
    proxy_pass $rootbeat_hub/api/ping-tasks;
}

location = /api/ssh-bans/preview {
    auth_request /_rootbeat_ssh_preview;
    alias /var/lib/rootbeat-agent/ssh-state/preview.json;
    include /etc/nginx/conf.d/rootbeat-ui/nocache.inc;
}

location = /api/ssh-bans/full {
    if ($cookie_rootbeat_session = "") { return 401; }
    if ($http_sec_fetch_site ~* "^(same-site|cross-site)$") { return 403; }
    set $rootbeat_origin "https://$http_host";
    if ($http_origin = "") { set $rootbeat_origin ""; }
    if ($http_origin != $rootbeat_origin) { return 403; }
    auth_request /_rootbeat_ssh_auth;
    alias /var/lib/rootbeat-agent/ssh-state/full.json;
    include /etc/nginx/conf.d/rootbeat-ui/nocache.inc;
}

location ^~ /rootbeat-ssh/ { return 404; }
location ^~ /api/ssh-bans/ { return 404; }
