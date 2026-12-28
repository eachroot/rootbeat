"""Sample native Linux processes, including all threads. CPU is % of one logical CPU."""

import json
import os
import statistics
import time
import sys
from pathlib import Path


def snapshot(pid):
    proc = Path("/proc") / str(pid)
    data = {
        k: int(v.split()[0])
        for k, v in (
            r.split(":", 1)
            for r in (proc / "smaps_rollup").read_text().splitlines()[1:]
        )
    }
    status = {
        k: v.strip()
        for k, v in (
            r.split(":", 1)
            for r in (proc / "status").read_text().splitlines()
            if ":" in r
        )
    }
    stat = (proc / "stat").read_text().rsplit(")", 1)[1].split()
    return {
        "rss": data["Rss"],
        "pss": data["Pss"],
        "private": data["Private_Dirty"] + data["Private_Clean"],
        "anonymous": data["Anonymous"],
        "threads": int(status["Threads"]),
        "ticks": int(stat[11]) + int(stat[12]),
        "start": stat[19],
        "cpu_ns": sum(
            int(x.read_text().split()[0]) for x in (proc / "task").glob("*/schedstat")
        ),
    }


def compare(pids, seconds):
    samples = {k: [] for k in pids}
    t = time.monotonic()
    for i in range(seconds + 1):
        if i:
            time.sleep(max(0, t + i - time.monotonic()))
        for k, pid in pids.items():
            samples[k].append(snapshot(pid))
    duration = time.monotonic() - t
    result = {"seconds": round(duration, 2), "units": "KiB, % one core"}
    for k, s in samples.items():
        a, b = s[0], s[-1]
        assert a["start"] == b["start"]
        result[k] = {
            m: statistics.median(x[m] for x in s)
            for m in ["rss", "pss", "private", "anonymous", "threads"]
        }
        result[k].update(
            rss_range=[min(x["rss"] for x in s), max(x["rss"] for x in s)],
            cpu_ticks_pct=round(
                (b["ticks"] - a["ticks"]) * 100 / os.sysconf("SC_CLK_TCK") / duration, 4
            ),
            cpu_sched_pct=round((b["cpu_ns"] - a["cpu_ns"]) / 1e7 / duration, 4),
        )
    return result


if __name__ == "__main__":
    print(
        json.dumps(
            compare(
                {"baseline": int(sys.argv[1]), "candidate": int(sys.argv[2])},
                int(sys.argv[3]),
            )
        )
    )
