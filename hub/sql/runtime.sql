CREATE TABLE IF NOT EXISTS hub_event (
 seq INTEGER PRIMARY KEY, node_id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
 at INTEGER NOT NULL, kind TEXT NOT NULL
);
CREATE TEMP TABLE live (
  id INTEGER PRIMARY KEY, connection INTEGER UNIQUE NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0, cadence INTEGER, first INTEGER, samples INTEGER NOT NULL DEFAULT 0,
  doc TEXT NOT NULL DEFAULT '{}'
);
CREATE TEMP TABLE tally AS SELECT * FROM main.traffic;
CREATE UNIQUE INDEX temp.by_node ON tally(node_id);
CREATE TEMP TABLE reading (
  id INTEGER, ts INTEGER, cpu REAL, mem INTEGER, swap INTEGER, disk INTEGER,
  rx INTEGER, tx INTEGER, tcp INTEGER, udp INTEGER, procs INTEGER
);
-- Carry the final incomplete minute through a graceful restart.
CREATE TABLE IF NOT EXISTS hub_pending (
  id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE, ts INTEGER, cpu REAL,
  mem INTEGER, swap INTEGER, disk INTEGER, rx INTEGER, tx INTEGER, tcp INTEGER,
  udp INTEGER, procs INTEGER
);
-- Per-node activity lives only as long as this connection to SQLite.
CREATE TEMP TABLE active_samples(id INTEGER PRIMARY KEY, seen INTEGER NOT NULL);
CREATE TEMP TRIGGER remember_sample AFTER INSERT ON reading BEGIN
 INSERT INTO active_samples VALUES(new.id,new.ts)
 ON CONFLICT(id) DO UPDATE SET seen=max(seen,excluded.seen);
END;
CREATE INDEX temp.reading_time ON reading(ts);
-- Recovering unfinished samples populates the same index as live ingestion.
INSERT INTO reading SELECT * FROM hub_pending;
CREATE TEMP TABLE throttle (addr TEXT NOT NULL, what TEXT NOT NULL, first INTEGER NOT NULL,
    fails INTEGER NOT NULL, PRIMARY KEY(addr,what));
CREATE TEMP VIEW usage_now AS
 SELECT l.id,l.connection,l.seen,l.cadence,l.doc,
  coalesce(nullif(n.billing_timezone,''),(select value from setting where key='timezone'),'UTC') AS zone,
  coalesce(json_extract(l.doc,'$.boot_id'),'') AS boot,
  coalesce(json_extract(l.doc,'$.net_rx_total'),0) AS rx,
  coalesce(json_extract(l.doc,'$.net_tx_total'),0) AS tx
 FROM live l JOIN node n ON n.id=l.id;
CREATE TEMP VIEW figures AS
 SELECT id,seen,cadence,
  json_extract(doc,'$.cpu') AS cpu, json_extract(doc,'$.load') AS load,
  json_extract(doc,'$.uptime') AS uptime, json_extract(doc,'$.mem_total') AS mem_total,
  json_extract(doc,'$.mem_used') AS mem_used, json_extract(doc,'$.swap_total') AS swap_total,
  json_extract(doc,'$.swap_used') AS swap_used, json_extract(doc,'$.disk_total') AS disk_total,
  json_extract(doc,'$.disk_used') AS disk_used, json_extract(doc,'$.net_rx') AS net_rx,
  json_extract(doc,'$.net_tx') AS net_tx, json_extract(doc,'$.tcp') AS tcp,
  json_extract(doc,'$.udp') AS udp, json_extract(doc,'$.procs') AS procs,
  json_extract(doc,'$.iface') AS iface
 FROM live;
