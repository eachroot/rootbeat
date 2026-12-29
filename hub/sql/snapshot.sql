WITH visible AS (
 SELECT n.id,n.sort,
 json_object(
   'id',n.id,'name',n.name,'sort',n.sort,'public',json(iif(n.public,'true','false')),
   'group',n.group_name,'public_remark',n.public_remark,
   'online',json(iif(f.id is not null,'true','false')),
   'ssh_bans',json(f.bans),
   'last_seen',coalesce(nullif(f.seen,0),n.last_seen),
   'last_seen_ago',max(0,unixepoch()-nullif(coalesce(nullif(f.seen,0),n.last_seen),0)),
   'agent_version',n.agent_version,'os',n.os,'arch',n.arch,'kernel',n.kernel,'virt',n.virt,
   'cpu_name',n.cpu_name,'cpu_cores',n.cpu_cores,
   'mem_total',coalesce(f.mem_total,n.mem_total),'disk_total',coalesce(f.disk_total,n.disk_total),
   'swap_total',coalesce(f.swap_total,n.swap_total),
   'price',n.price,'currency',n.currency,'billing_cycle',n.billing_cycle,'expires_at',n.expires_at,
   'expires_in',cast(julianday(n.expires_at)-julianday(date(unixepoch()+zone_seconds(coalesce(nullif(n.billing_timezone,''),(SELECT value FROM setting WHERE key='timezone'),'UTC'),unixepoch()),'unixepoch')) as integer),
   'country',coalesce(nullif(n.country_pin,''),n.country),
   'traffic_limit',n.traffic_limit,'traffic_base',n.traffic_base,'traffic_mode',n.traffic_mode,
   'traffic_reset_day',n.traffic_reset_day,'month_start',t.month_start,'day_rx',t.day_rx,'day_tx',t.day_tx,
   'month_rx',t.month_rx,'month_tx',t.month_tx,'total_rx',t.total_rx,'total_tx',t.total_tx,
   'month_used',case n.traffic_mode when 'up' then t.month_tx when 'down' then t.month_rx when 'max' then max(t.month_rx,t.month_tx) else t.month_tx+t.month_rx end,
   'metrics',json(case when f.seen>0 then
     json_patch(json_object('uptime',f.uptime,'cpu',f.cpu,'load',json(f.load),
       'mem_total',f.mem_total,'mem_used',f.mem_used,'swap_total',f.swap_total,'swap_used',f.swap_used,
       'disk_total',f.disk_total,'disk_used',f.disk_used,'net_rx',f.net_rx,'net_tx',f.net_tx,
       'tcp',f.tcp,'udp',f.udp,'procs',f.procs,'month_rx',t.month_rx,'month_tx',t.month_tx,
       'total_rx',t.total_rx,'total_tx',t.total_tx),iif(?1='1',json_object('iface',f.iface),'{}')) end)
 ) AS shared,
 CASE WHEN ?1='1' THEN json_object(
    'hostname',n.hostname,'notify',json(iif(n.notify,'true','false')),
    'country_auto',n.country,'country_pin',n.country_pin,'billing_timezone',n.billing_timezone,
    'traffic_reset_time',n.traffic_reset_time,'remark',n.remark,'ip',n.ip,'ipv4',n.ipv4,'ipv6',n.ipv6,
    'ipv4_auto',n.ipv4,'ipv6_auto',n.ipv6,'ipv4_pin',n.ipv4_pin,'ipv6_pin',n.ipv6_pin,
    'addresses',json((SELECT json_group_array(json_object('address',a,'source',s)) FROM (
        SELECT coalesce(nullif(n.ipv4_pin,''),nullif(n.ipv4,''),n.ip) AS a,
          iif(n.ipv4_pin!='','pin',iif(n.ipv4!='','interface','connection')) AS s
        UNION ALL SELECT coalesce(nullif(n.ipv6_pin,''),n.ipv6),iif(n.ipv6_pin!='','pin','interface')
    ) WHERE a!=''))
 ) END AS private, f.cadence
 FROM node n JOIN tally t ON t.node_id=n.id LEFT JOIN live f ON f.id=n.id
 WHERE ?1='1' OR n.public=1 ORDER BY n.sort,n.id
)
SELECT json_object('admin',json(iif(?1='1','true','false')),
  'nodes',json_group_array(json(iif(?1='1',json_set(json_patch(shared,private),'$.interval',cast(cadence as integer)),shared))))
FROM visible
