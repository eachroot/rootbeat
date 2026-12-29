CREATE TABLE IF NOT EXISTS hub_event (
 seq INTEGER PRIMARY KEY, node_id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
 at INTEGER NOT NULL, kind TEXT NOT NULL
);
-- Decode samples once. Both protocols populate the same connection-local
-- columns, so reads, traffic accounting and history skip JSON extraction.
CREATE TEMP TABLE live (
  id INTEGER PRIMARY KEY, connection INTEGER UNIQUE NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0, cadence INTEGER, first INTEGER, samples INTEGER NOT NULL DEFAULT 0,
  boot_id TEXT, iface TEXT, mem_total INTEGER, swap_total INTEGER, disk_total INTEGER,
  uptime INTEGER, cpu REAL, load TEXT, mem_used INTEGER, swap_used INTEGER, disk_used INTEGER,
  net_rx_total INTEGER, net_tx_total INTEGER, net_rx INTEGER, net_tx INTEGER,
  tcp INTEGER, udp INTEGER, procs INTEGER, bans TEXT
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
 SELECT l.id,l.seen,n.traffic_reset_day AS day,n.traffic_reset_time AS cut,
  coalesce(nullif(n.billing_timezone,''),(select value FROM setting where key='timezone'),'UTC') AS zone,
  coalesce(l.boot_id,'') AS boot,coalesce(l.net_rx_total,0) AS rx,coalesce(l.net_tx_total,0) AS tx
 FROM live l JOIN node n ON n.id=l.id;
