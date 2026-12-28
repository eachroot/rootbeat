-- Roll complete hours outside the seven-day detail window. The hourly rows
-- and removal of the corresponding source samples always commit together.
BEGIN IMMEDIATE;
CREATE TEMP TABLE fold(until INTEGER);
INSERT INTO fold VALUES((unixepoch()/3600-168)*3600);
INSERT OR REPLACE INTO metric_hour
 (node_id,ts,minutes,cpu,cpu_max,mem_used,swap_used,disk_used,net_rx,net_tx,
  net_rx_max,net_tx_max,tcp,udp,procs)
 SELECT node_id,ts/3600*3600,count(*),avg(cpu),max(max(cpu_max,cpu)),
  cast(avg(mem_used) AS integer),cast(avg(swap_used) AS integer),
  cast(avg(disk_used) AS integer),cast(avg(net_rx) AS integer),cast(avg(net_tx) AS integer),
  max(max(net_rx_max,net_rx)),max(max(net_tx_max,net_tx)),
  cast(round(avg(tcp)) AS integer),cast(round(avg(udp)) AS integer),cast(round(avg(procs)) AS integer)
 FROM metric WHERE ts<(SELECT until FROM fold) AND node_id IN (SELECT id FROM node)
 GROUP BY node_id,ts/3600;
WITH source AS (
 SELECT node_id,task_id,ts/3600 AS bucket,iif(latency<0,null,latency) AS ms
 FROM ping_record WHERE ts<(SELECT until FROM fold) AND node_id IN (SELECT id FROM node)
 AND task_id IN (SELECT id FROM ping_task)
), ranked AS (
 SELECT *,row_number() OVER (PARTITION BY node_id,task_id,bucket ORDER BY ms NULLS LAST) AS pos,
  count(ms) OVER (PARTITION BY node_id,task_id,bucket) AS replies FROM source
)
INSERT OR REPLACE INTO ping_hour(node_id,task_id,ts,answered,lost,latency,lo,hi)
 SELECT node_id,task_id,bucket*3600,count(ms),count(*)-count(ms),
  cast(avg(ms) FILTER(WHERE pos IN ((replies+1)/2,(replies+2)/2)) AS integer),
  min(ms),max(ms) FROM ranked GROUP BY node_id,task_id,bucket;
DELETE FROM metric WHERE node_id IN (SELECT id FROM node) AND ts<(SELECT until FROM fold);
DELETE FROM ping_record WHERE node_id IN (SELECT id FROM node) AND ts<(SELECT until FROM fold);
INSERT OR REPLACE INTO setting(key,value)
 SELECT 'history_rolled',cast(until AS text) FROM fold;
DROP TABLE temp.fold;
COMMIT;
