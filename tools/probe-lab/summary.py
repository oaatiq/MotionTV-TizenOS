#!/usr/bin/env python3
"""Summarises exported results (tools/probe-lab/results/*.jsonl) as Markdown, for the gate G1 review.

    python3 tools/probe-lab/summary.py                       # every file in results/
    python3 tools/probe-lab/summary.py results/a.jsonl ...   # chosen files

It prints, per TV and per packaging variant (build access): the device inventory, the latest result of
every test case, a suggested CORS grade, and the tune times. Every export holds all of a TV's records,
so records repeated across exports are counted once. The suggested grade follows the test plan's rule;
the decision stays with the people reviewing it.
"""

import glob
import json
import os
import sys
from collections import OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))


def read(paths):
    seen = set()
    records = []
    for path in paths:
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line in seen:
                    continue
                seen.add(line)
                try:
                    records.append(json.loads(line))
                except ValueError:
                    pass
    return records


def percentile(values, p):
    if not values:
        return None
    s = sorted(values)
    k = max(0, min(len(s) - 1, int(round(p / 100.0 * len(s) + 0.5)) - 1))
    return s[k]


def median(values):
    if not values:
        return None
    s = sorted(values)
    mid = len(s) // 2
    return s[mid] if len(s) % 2 else round((s[mid - 1] + s[mid]) / 2)


def fmt(v):
    return "—" if v is None else str(v)


def cors_grade(latest):
    """The plan's grades, from the provider cases (the lab ones explain them)."""
    def result(case):
        r = latest.get(case)
        return r["result"] if r else None
    direct = [c for c in ("NET-05 provider-m3u/xhr", "NET-05 provider-m3u/fetch", "NET-05 provider-xtream/xhr", "NET-05 provider-xtream/fetch")]
    platform = ["NET-05 provider-m3u/download-api", "NET-05 provider-xtream/download-api"]
    ran = [c for c in direct + platform if result(c) in ("PASS", "FAIL")]
    if not ran:
        return "not enough data: run the NET-05 provider cases with a provider in Setup"
    if any(result(c) == "PASS" for c in direct):
        return "Pass: the provider is read directly (XHR or fetch)"
    if any(result(c) == "PASS" for c in platform):
        return "Conditional pass: only the Tizen Download API reads the provider (a device-local alternative)"
    return "Fail: no method on this TV read the provider. A relay would be needed; per the plan, document this and ask for approval first"


def main():
    paths = sys.argv[1:] or sorted(glob.glob(os.path.join(HERE, "results", "*.jsonl")))
    if not paths:
        print("No results: export from the app (Results and export) with the lab running.")
        return 1
    records = read(paths)
    groups = OrderedDict()
    devices = {}
    for r in records:
        kind = r.get("kind")
        if kind == "device":
            s = r.get("summary") or {}
            devices[s.get("tvModel")] = r
            continue
        if kind not in ("test", "tune"):
            continue
        key = (r.get("tvModel") or "unknown TV", r.get("buildAccess") or "unknown")
        groups.setdefault(key, []).append(r)

    print("# MotionTV Probe results\n")
    print("From %d file(s), %d distinct records.\n" % (len(paths), len(records)))

    print("## Device inventory\n")
    print("| TV model | Firmware | Tizen | Chromium | Connection | Build access |")
    print("|---|---|---|---|---|---|")
    for model, d in devices.items():
        s = d.get("summary") or {}
        print("| %s | %s | %s | %s | %s | %s |" % tuple(fmt(s.get(k)) for k in ("tvModel", "firmware", "tizenVersion", "chromium", "connection", "buildAccess")))
    print()

    for (model, access), rows in groups.items():
        tests = sorted([r for r in rows if r.get("kind") == "test"], key=lambda r: r.get("at") or "")
        tunes = [r for r in rows if r.get("kind") == "tune"]
        print("## %s · build access: %s\n" % (model, access))
        latest = OrderedDict()
        counts = {}
        for r in tests:
            case = "%s %s" % (r.get("testId"), r.get("caseId"))
            latest[case] = r
            c = counts.setdefault(case, {})
            c[r["result"]] = c.get(r["result"], 0) + 1
        if latest:
            print("| Case | Latest | Outcome | HTTP | Reached server | ms | Runs |")
            print("|---|---|---|---|---|---|---|")
            for case in sorted(latest):
                r = latest[case]
                runs = ", ".join("%d %s" % (n, k) for k, n in sorted(counts[case].items()))
                print("| %s | %s | %s | %s | %s | %s | %s |" % (case, r["result"], r.get("outcome"), fmt(r.get("httpStatus")), r.get("reachedServer"), fmt(r.get("durationMs")), runs))
            print("\n**Suggested CORS grade:** %s\n" % cors_grade(latest))
        if tunes:
            ok = [t for t in tunes if t.get("playbackSucceeded") is True]
            failed = [t for t in tunes if t.get("playbackSucceeded") is False]
            starts = [t["startupMs"] for t in ok if t.get("startupMs") is not None]
            switches = [t["channelSwitchMs"] for t in ok if t.get("channelSwitchMs") is not None]
            pictures = [t["firstReportFromTuneMs"] for t in ok if t.get("firstReportFromTuneMs") is not None]
            print("Tunes: %d played, %d failed, %d left before a picture (not counted)." % (len(ok), len(failed), len(tunes) - len(ok) - len(failed)))
            print("Startup (selection to first playback report): median %s ms, P95 %s ms, n=%d." % (fmt(median(starts)), fmt(percentile(starts, 95)), len(starts)))
            print("Switch (selection to first playback report): median %s ms, P95 %s ms, n=%d." % (fmt(median(switches)), fmt(percentile(switches, 95)), len(switches)))
            print("Tune to first playback report (comparable with Android's \"Picture in\"): median %s ms, n=%d." % (fmt(median(pictures)), len(pictures)))
            codes = {}
            for t in failed:
                codes[t.get("errorCode")] = codes.get(t.get("errorCode"), 0) + 1
            if codes:
                print("Failure codes: " + ", ".join("%s × %d" % (k, n) for k, n in sorted(codes.items(), key=lambda x: -x[1])))
            print("\nThese times end at AVPlay's first playback report, not a confirmed visible frame; see docs/TEST-PROTOCOL.md.\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
