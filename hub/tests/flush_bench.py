"""Compare complete flush transactions on identical synthetic, in-memory databases."""

import argparse
from contextlib import closing
from pathlib import Path
import sqlite3
import statistics
import time

sql = Path(__file__).resolve().parents[1] / "sql"


def read(name):
    return (sql / (name + ".sql")).read_text(encoding="utf8")


current = read("flush")
reference = Path(__file__).with_name("flush_reference.sql").read_text(encoding="utf8")
runtime = read("runtime")
original_runtime = (
    runtime[: runtime.index("-- Per-node activity")]
    + runtime[runtime.index("INSERT INTO reading SELECT * FROM hub_pending;") :]
)
epoch = 1_800_000_000


def setup(n, optimized):
    db = sqlite3.connect(":memory:", isolation_level=None)
    db.executescript(
        "PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=ON;" + read("schema")
    )
    db.executescript(f"""
    WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i<{n})
    INSERT INTO node(id,name,token,sort,created_at) SELECT i,'n'||i,'fixture-'||i,i,0 FROM ids;
    INSERT INTO traffic(node_id) SELECT id FROM node;
    """)
    db.executescript(runtime if optimized else original_runtime)
    db.executescript(f"""
    INSERT INTO live(id,connection,seen) SELECT id,id,{epoch} FROM node;
    UPDATE tally SET total_rx=node_id*1024;
    """)
    return db


def trial(db, script, samples, mode):
    # Freeze the clock and compare exactly the same readings. Time the complete
    # SQL transactions and the cost of inserting readings separately.
    inserts = flushes = 0
    start_second = 0
    for end_second in [15, 30, 45, 60] if mode == "minute" else [samples]:
        clock = epoch + (60 if mode == "rollover" else end_second)
        db.create_function("unixepoch", 0, lambda: clock, deterministic=True)
        t = time.perf_counter_ns()
        db.executescript(f"""
        WITH RECURSIVE seconds(i) AS (SELECT {start_second} UNION ALL SELECT i+1 FROM seconds WHERE i<{end_second - 1})
        INSERT INTO reading SELECT id,{epoch}+i,10+i,90,0,20,30,40,2,3,10
          FROM seconds CROSS JOIN node;
        """)
        t2 = time.perf_counter_ns()
        db.executescript(script)
        t3 = time.perf_counter_ns()
        inserts += t2 - t
        flushes += t3 - t2
        start_second = end_second
    state = tuple(
        db.execute(f"SELECT * FROM {tbl} ORDER BY 1,2").fetchall()
        for tbl in ("node", "traffic", "metric", "hub_event", "reading", "hub_pending")
    )
    return inserts / 1e6, flushes / 1e6, state


def measure(n, samples, runs, mode):
    times = [[], []]
    inserts = [[], []]
    totals = [[], []]
    for run in range(runs + 1):
        states = []
        for i in (0, 1) if run % 2 == 0 else (1, 0):
            with closing(setup(n, bool(i))) as db:
                insert_ms, elapsed, state = trial(
                    db, (reference, current)[i], samples, mode
                )
                assert len(state[2]) == n * int(mode != "partial")
                last = epoch + samples - 1
                assert db.execute(
                    "SELECT min(last_seen),max(last_seen) FROM node"
                ).fetchone() == (last, last)
                if i:
                    assert db.execute("SELECT count(*) FROM active_samples").fetchone()[
                        0
                    ] == (n if mode == "partial" else 0)
                states.append(state)
                if run:
                    times[i].append(elapsed)
                    inserts[i].append(insert_ms)
                    totals[i].append(elapsed + insert_ms)
        assert states[0] == states[1], "flush output differs"
    a, b = map(statistics.median, times)
    x, y = map(statistics.median, inserts)
    before, after = map(statistics.median, totals)
    print(
        f"{n:>5} x {samples} {mode:8} flush {a:.3f} -> {b:.3f} ms ({a / b:.1f}x), "
        f"insert {x:.3f} -> {y:.3f}, combined {before:.3f} -> {after:.3f} ms ({before / after:.1f}x), equal",
        flush=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--nodes", nargs="+", type=int, default=[1, 100, 500])
    parser.add_argument("--samples", type=int, default=45)
    parser.add_argument("--runs", type=int, default=5)
    args = parser.parse_args()
    assert 1 <= args.samples <= 59 and args.runs >= 1 and min(args.nodes) >= 1
    print(
        "SQLite",
        sqlite3.sqlite_version,
        "in memory, full transaction, median of",
        args.runs,
    )
    for n in args.nodes:
        for mode in ("partial", "rollover", "minute"):
            measure(n, 60 if mode == "minute" else args.samples, args.runs, mode)
