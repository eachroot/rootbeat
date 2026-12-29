SELECT json_object(
 'site_name',coalesce((SELECT value FROM setting WHERE key='site_name'),'RootBeat'),
 'retention_days',?1,'public_page',coalesce((SELECT value FROM setting WHERE key='public_page'),'on'),
 'timezone',coalesce((SELECT value FROM setting WHERE key='timezone'),''),
 'timezone_system','UTC','timezone_offset',zone_seconds((SELECT value FROM setting WHERE key='timezone'),unixepoch()),
 'timezones',json(?2),'timezones_unresolved',json('[]'),
 'theme',coalesce((SELECT value FROM setting WHERE key='theme' AND value IN ('emerald','quartz')),'default'),
 'origin_cdn_only','off','your_address',?3,'github_secret_set',json('false'),
 'register_key',coalesce((SELECT value FROM setting WHERE key='register_key' AND
    (SELECT cast(value as integer) FROM setting WHERE key='register_until')>unixepoch()),''),
 'register_left',max(0,coalesce((SELECT cast(value AS integer) FROM setting WHERE key='register_until'),0)-unixepoch()),
 'update_notice',coalesce((SELECT value FROM setting WHERE key='update_notice'),'on'),
 'github_client_id','','github_allowed_users','','github_proxy','',
 'favicon',coalesce((SELECT value FROM setting WHERE key='favicon'),''),
 'touch_icon',coalesce((SELECT value FROM setting WHERE key='touch_icon'),''))
