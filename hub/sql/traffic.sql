WITH source AS (
 SELECT u.*,n.traffic_reset_day AS day,n.traffic_reset_time AS cut,
 date(u.seen+zone_seconds(u.zone,u.seen),'unixepoch') AS today,
 date(u.seen+zone_seconds(u.zone,u.seen)-n.traffic_reset_time,'unixepoch') as billing_date,
 CASE WHEN t.boot_id='' THEN 0 WHEN u.boot<>t.boot_id THEN u.rx ELSE max(0,u.rx-t.last_rx) END AS dx,
 CASE WHEN t.boot_id='' THEN 0 WHEN u.boot<>t.boot_id THEN u.tx ELSE max(0,u.tx-t.last_tx) END AS dy
 FROM usage_now u JOIN node n ON n.id=u.id JOIN tally t ON t.node_id=n.id WHERE u.id=?1
), cycle AS (
 SELECT *,date(billing_date,'start of month',
  CASE WHEN cast(strftime('%d',date(billing_date,'+1 day')) as integer)=1 OR cast(strftime('%d',billing_date) as integer)>=day THEN '0 months' ELSE '-1 month' END) AS base FROM source
), diff AS (
 SELECT *,min(date(base,printf('+%d days',day-1)),date(base,'+1 month','-1 day')) AS start FROM cycle
)
UPDATE tally SET boot_id=d.boot,last_rx=d.rx,last_tx=d.tx,
 total_rx=total_rx+d.dx,total_tx=total_tx+d.dy,
 month_rx=CASE WHEN month_start=d.start THEN month_rx ELSE 0 END+d.dx,
 month_tx=CASE WHEN month_start=d.start THEN month_tx ELSE 0 END+d.dy, month_start=d.start,
 day_rx=CASE WHEN day_start=d.today THEN day_rx ELSE 0 END+d.dx,
 day_tx=CASE WHEN day_start=d.today THEN day_tx ELSE 0 END+d.dy,day_start=d.today
 FROM diff AS d WHERE node_id=d.id
