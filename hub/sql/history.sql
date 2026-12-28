WITH source AS (
 SELECT *,1 AS w FROM metric WHERE node_id=?1 AND ts>=CAST(?2 AS INTEGER) AND ?4!='ping'
 UNION ALL
 SELECT node_id,ts,cpu,mem_used,swap_used,disk_used,net_rx,net_tx,tcp,udp,procs,net_rx_max,net_tx_max,cpu_max,minutes FROM metric_hour
 WHERE node_id=?1 AND ts>=CAST(?2 AS INTEGER) AND ?4!='ping' AND ts<coalesce((SELECT min(ts)/3600*3600 FROM metric WHERE node_id=?1),unixepoch())
), metrics AS (
 SELECT ts/?3*?3 AS bucket,sum(w) AS minutes,sum(cpu*w)/sum(w) AS cpu,max(max(cpu_max,cpu)) AS top,
 cast(sum(mem_used*w)/sum(w) as integer) AS mem,cast(sum(swap_used*w)/sum(w) as integer) AS swap,
 cast(sum(disk_used*w)/sum(w) as integer) AS disk,cast(sum(net_rx*w)/sum(w) as integer) AS rx,
 cast(sum(net_tx*w)/sum(w) as integer) AS tx,max(max(net_rx_max,net_rx)) AS rxmax,max(max(net_tx_max,net_tx)) AS txmax,
 sum(tcp*w)/sum(w) AS a,sum(udp*w)/sum(w) AS b,sum(procs*w)/sum(w) AS c
 FROM source GROUP BY ts/?3 ORDER BY ts/?3
), ping AS (
 SELECT r.task_id,r.ts/?3*?3 AS bucket,t.sort,
 iif(r.latency<0,null,r.latency) AS ms,r.latency<0 AS lost,r.latency>=0 AS good,
 iif(r.latency<0,null,r.latency) AS lo,iif(r.latency<0,null,r.latency) AS hi
 FROM ping_record r JOIN ping_node n USING(node_id,task_id) JOIN ping_task t ON t.id=r.task_id
 WHERE r.node_id=?1 AND r.ts>=CAST(?2 AS INTEGER) AND ?4!='metrics'
 UNION ALL
 SELECT r.task_id,r.ts/?3*?3,t.sort,r.latency,r.lost,r.answered,r.lo,r.hi
 FROM ping_hour r JOIN ping_node n USING(node_id,task_id) JOIN ping_task t ON t.id=r.task_id
 WHERE r.node_id=?1 AND r.ts>=CAST(?2 AS INTEGER) AND ?4!='metrics' AND r.ts<coalesce((SELECT min(ts)/3600*3600 FROM ping_record WHERE node_id=?1),unixepoch())
), ranked AS (
 SELECT *,sum(good) OVER(PARTITION BY task_id,bucket ORDER BY ms NULLS LAST ROWS UNBOUNDED PRECEDING) AS pos,
 sum(good) OVER(PARTITION BY task_id,bucket) AS replies FROM ping
), records AS (
 SELECT task_id,bucket,min(lo) lo,max(hi) hi,sum(lost) lost,sum(lost+good) total,
 (min(ms) FILTER(WHERE pos>=(replies+1)/2)+min(ms) FILTER(WHERE pos>=replies/2+1))/2 AS latency
 FROM ranked GROUP BY task_id,bucket ORDER BY sort,task_id,bucket
)
SELECT json_object('step',CAST(?3 AS INTEGER),
 'metrics',json((SELECT json_group_array(json_object('ts',bucket,'cpu',cpu,'cpu_max',top,'minutes',minutes,
 'mem_used',mem,'swap_used',swap,'disk_used',disk,'net_rx',rx,'net_tx',tx,'net_rx_max',rxmax,'net_tx_max',txmax,
 'tcp',a,'udp',b,'procs',c)) FROM metrics)),
 'ping',json((SELECT json_group_array(json_object('task_id',task_id,'ts',bucket,'latency',latency,'band',json_array(lo,hi),
 'loss',cast((100*lost+total-1)/total AS INTEGER))) FROM records)),
 'probes',json((SELECT json_group_object(id,name) FROM ping_task JOIN ping_node ON task_id=id WHERE node_id=?1 AND ?4!='metrics')),
 'loss',json((SELECT json_group_object(task_id,rate) FROM (SELECT task_id,100.0*sum(lost)/sum(total) rate FROM records GROUP BY task_id HAVING sum(lost)>0))))
