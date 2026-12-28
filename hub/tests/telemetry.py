"""Exercise the same live table, traffic cutovers and snapshot as the native Hub."""

from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3

SQL = Path(__file__).resolve().parents[1] / "sql"


def statement(name):
    return (SQL / (name + ".sql")).read_text(encoding="utf8")


def check(legacy):
    db = sqlite3.connect(":memory:", isolation_level=None)
    stamp = 0
    db.create_function("unixepoch", 0, lambda: stamp)
    db.create_function(
        "zone_seconds", 2, lambda zone, ts: 8 * 3600 if zone == "Asia/Shanghai" else 0
    )
    db.executescript(statement("schema"))
    db.executescript("""
        INSERT INTO node(id,name,token,sort,created_at,public,billing_timezone,traffic_reset_day,traffic_reset_time)
        VALUES(1,'one','simulated',1,0,1,'Asia/Shanghai',31,3600);
        INSERT INTO traffic(node_id) VALUES(1);
    """)
    db.executescript(statement("runtime"))
    db.execute("INSERT INTO live(id,connection) VALUES(1,10)")
    seq = 0

    def sample(utc, rx, tx, epoch=None):
        nonlocal stamp, seq
        stamp = int(
            datetime.fromisoformat(utc).replace(tzinfo=timezone.utc).timestamp()
        )
        seq += 1
        body = {
            "seq": seq,
            "type": "sample",
            "data": [50 + seq, 1234, [1, 2, 3], 100, 0, 90, rx, tx, 3, 4, 5, 6, 7],
        }
        if epoch:
            body["base"] = [epoch, "eth0", 200, 0, 300]
        if legacy:
            body = dict(
                uptime=50 + seq,
                cpu=12.34,
                load=[1, 2, 3],
                mem_used=100,
                swap_used=0,
                disk_used=90,
                net_rx_total=rx,
                net_tx_total=tx,
                net_rx=3,
                net_tx=4,
                tcp=5,
                udp=6,
                procs=7,
            )
            if epoch:
                body.update(
                    boot_id=epoch,
                    iface="eth0",
                    mem_total=200,
                    swap_total=0,
                    disk_total=300,
                )
        result = db.execute(
            statement("report" if legacy else "sample"),
            {"1": "1", "2": json.dumps(body), "3": str(stamp * 1000)},
        ).fetchall()
        assert result == [(1,)]
        db.execute(statement("traffic"), {"1": "1"})
        private = json.loads(
            db.execute(statement("snapshot"), {"1": "1"}).fetchone()[0]
        )["nodes"][0]
        public = json.loads(
            db.execute(statement("snapshot"), {"1": "0"}).fetchone()[0]
        )["nodes"][0]
        m = private["metrics"]
        assert m["cpu"] == 12.34 and m["load"] == [1, 2, 3] and m["uptime"] == 50 + seq
        assert m["mem_total"] == 200 and m["disk_total"] == 300 and m["iface"] == "eth0"
        assert (
            "iface" not in public["metrics"]
            and public["total_rx"] == private["total_rx"]
        )
        return db.execute("""SELECT total_rx,total_tx,day_rx,day_tx,month_rx,month_tx,month_start
                             FROM tally WHERE node_id=1""").fetchone()

    # Local midnight and 01:00 billing cutoff are distinct. February has no 31st.
    assert sample("2026-02-27T15:58", 100, 500, "A") == (0, 0, 0, 0, 0, 0, "2026-01-31")
    assert sample("2026-02-27T15:59", 110, 520) == (
        10,
        20,
        10,
        20,
        10,
        20,
        "2026-01-31",
    )
    assert sample("2026-02-27T16:00", 120, 540) == (
        20,
        40,
        10,
        20,
        20,
        40,
        "2026-01-31",
    )
    assert sample("2026-02-27T17:00", 135, 545) == (35, 45, 25, 25, 15, 5, "2026-02-28")
    assert sample("2026-02-27T17:01", 2, 4, "B") == (
        37,
        49,
        27,
        29,
        17,
        9,
        "2026-02-28",
    )
    assert sample("2026-02-27T17:02", 0, 0) == (37, 49, 27, 29, 17, 9, "2026-02-28")
    db.close()


if __name__ == "__main__":
    for legacy in (False, True):
        check(legacy)
    print(
        "PASS v1 and legacy live metrics, privacy, traffic deltas, day and month cutovers"
    )
