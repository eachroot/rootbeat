BEGIN IMMEDIATE;
UPDATE traffic SET (boot_id,last_rx,last_tx,total_rx,total_tx,month_rx,month_tx,month_start,day_rx,day_tx,day_start)=
 (SELECT boot_id,last_rx,last_tx,total_rx,total_tx,month_rx,month_tx,month_start,day_rx,day_tx,day_start
  FROM tally WHERE node_id=traffic.node_id) WHERE node_id IN (SELECT id FROM active_samples);
UPDATE node SET last_seen=a.seen FROM active_samples a WHERE node.id=a.id;
-- Timestamp each completed interval at its end. Keep any existing
-- point if the clock moves back or another process already wrote this minute.
INSERT INTO metric(node_id,ts,cpu,mem_used,swap_used,disk_used,net_rx,net_tx,tcp,udp,procs,net_rx_max,net_tx_max,cpu_max)
 SELECT id,(ts/60+1)*60,avg(cpu),CAST(avg(mem) AS INTEGER),CAST(avg(swap) AS INTEGER),CAST(avg(disk) AS INTEGER),
  CAST(avg(rx) AS INTEGER),CAST(avg(tx) AS INTEGER),CAST(round(avg(tcp)) AS INTEGER),
  CAST(round(avg(udp)) AS INTEGER),CAST(round(avg(procs)) AS INTEGER),max(rx),max(tx),max(cpu)
 FROM reading WHERE ts<(unixepoch()/60)*60 GROUP BY id,ts/60
 ON CONFLICT(node_id,ts) DO NOTHING;
DELETE FROM reading WHERE ts<(unixepoch()/60)*60;
DELETE FROM active_samples WHERE seen<(unixepoch()/60)*60;
DELETE FROM hub_pending WHERE ts<(unixepoch()/60)*60;
UPDATE node SET down_since=0 WHERE notify=0 AND down_since!=0;
UPDATE node SET down_since=unixepoch() WHERE notify=1 AND down_since=0
 AND last_seen>0 AND id NOT IN (SELECT id FROM live);
INSERT INTO hub_event(node_id,at,kind)
 SELECT id,unixepoch(),'offline' FROM node WHERE notify=1 AND down_since>0
 AND id NOT IN (SELECT id FROM live) AND down_since<=unixepoch()-60
 AND NOT EXISTS(SELECT 1 FROM hub_event WHERE node_id=node.id AND kind='offline' AND at>=node.down_since);
INSERT INTO hub_event(node_id,at,kind)
 SELECT id,unixepoch(),'online' FROM node WHERE notify=1 AND down_since>0
 AND id IN (SELECT id FROM live WHERE seen>0)
 AND EXISTS(SELECT 1 FROM hub_event WHERE node_id=node.id AND kind='offline' AND at>=node.down_since);
UPDATE node SET down_since=0 WHERE down_since>0 AND id IN (SELECT id FROM live WHERE seen>0);
COMMIT;
