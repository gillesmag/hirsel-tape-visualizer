#!/usr/bin/env python3
"""Recording overhead sweep: every config x mode x N.

Wall time is the median of RUNS runs (wait4 gives max RSS); user-space
instructions come from one `sudo perf stat` run. Results go to results.json.
"""
import json, os, statistics, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
BIN = os.path.join(HERE, "bin")
RUNS = int(os.environ.get("RUNS", "7"))
OUT = tempfile.mkdtemp(prefix="tape-bench-")

# name, binary, record tape, write sites
CONFIGS = [
    ("plain", "plain", False, False),
    ("main, capture off", "main", False, False),
    ("hooked, capture off", "hooked", False, False),
    ("main, recording", "main", True, False),
    ("hooked, recording", "hooked", True, False),
    ("hooked, recording + sites", "hooked", True, True),
]
MODES = {0: "compute", 1: "clock", 2: "write", 3: "pingpong"}
SIZES = [int(s) for s in os.environ.get("SIZES", "100,1000,10000,100000,1000000").split(",")]


def env_for(rec, sites):
    env = dict(os.environ)
    for k in ("HIRSEL_RECORD", "HIRSEL_TAPE_SITES"):
        env.pop(k, None)
    if rec:
        env["HIRSEL_RECORD"] = os.path.join(OUT, "t.tape")
    if sites:
        env["HIRSEL_TAPE_SITES"] = os.path.join(OUT, "t.sites")
    return env


def clean():
    for f in ("t.tape", "t.sites"):
        p = os.path.join(OUT, f)
        if os.path.exists(p):
            subprocess.run(["sudo", "rm", "-f", p]) if os.stat(p).st_uid == 0 else os.remove(p)


def once(argv, env):
    clean()
    t = time.perf_counter()
    p = subprocess.Popen(argv, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    _, status, ru = os.wait4(p.pid, 0)
    wall = time.perf_counter() - t
    err = p.stderr.read().decode(errors="replace")
    if status != 0:
        raise SystemExit(f"{argv} failed ({status}): {err[-400:]}")
    return wall, ru.ru_maxrss


def instructions(argv, env):
    clean()
    extra = [f"{k}={env[k]}" for k in ("HIRSEL_RECORD", "HIRSEL_TAPE_SITES") if k in env]
    r = subprocess.run(
        ["sudo", "env", *extra, "perf", "stat", "-x,", "-e", "instructions:u", "--", *argv],
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    for line in r.stderr.splitlines():
        parts = line.split(",")
        if len(parts) > 2 and parts[2].startswith("instructions"):
            return int(parts[0])
    raise SystemExit(r.stderr)


def size(name):
    p = os.path.join(OUT, name)
    return os.path.getsize(p) if os.path.exists(p) else 0


rows = []
for mode, mname in MODES.items():
    for n in SIZES:
        if mode == 3 and n > 300000:
            continue
        for cname, binary, rec, sites in CONFIGS:
            argv = [os.path.join(BIN, binary), str(mode), str(n)]
            env = env_for(rec, sites)
            once(argv, env)  # warm
            samples = [once(argv, env) for _ in range(RUNS)]
            tape, sfile = size("t.tape"), size("t.sites")
            ins = instructions(argv, env)
            row = dict(config=cname, mode=mname, n=n,
                       wall_ms=statistics.median(s[0] for s in samples) * 1e3,
                       wall_min_ms=min(s[0] for s in samples) * 1e3,
                       rss_kb=max(s[1] for s in samples),
                       instructions=ins, tape_bytes=tape, sites_bytes=sfile)
            rows.append(row)
            print(f"{mname:9} {n:>8} {cname:27} {row['wall_ms']:9.2f} ms {ins:>14,} ins "
                  f"{row['rss_kb']:>8} KiB tape {tape:>10} sites {sfile:>10}", flush=True)
clean()
json.dump(rows, open(os.path.join(HERE, "results.json"), "w"), indent=1)
