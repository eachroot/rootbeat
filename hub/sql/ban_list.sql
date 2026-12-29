-- Filter visibility in the request handler, then redact on the server.
-- The public response has no unmasked address, even in auxiliary fields.
WITH bans AS (
 SELECT e.value->>0 AS ip,e.value->>1 AS at
 FROM jail j,json_each(j.rows) e WHERE j.id=?1 AND j.published=1
)
SELECT json_object('total',bans->>'total','rev',bans->>'rev',
 'recent',(SELECT count(*) FROM bans WHERE at BETWEEN unixepoch()-86400 AND unixepoch()),
 'unknown',(SELECT count(*) FROM bans WHERE at=0),
 'rows',json((SELECT json_group_array(json_array(iif(?2='1',ip,mask_ip(ip)),at))
              FROM (SELECT ip,at FROM bans ORDER BY at DESC,ip LIMIT iif(?2='1',8192,4)))))
FROM live WHERE id=?1 AND bans IS NOT NULL
