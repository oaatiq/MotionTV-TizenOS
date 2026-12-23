#!/usr/bin/env python3
"""Summarises exported results (tools/probe-lab/results/*.jsonl) as Markdown, for the gate G1 review.

    python3 tools/probe-lab/summary.py                       # every file in results/
    python3 tools/probe-lab/summary.py results/a.jsonl ...   # chosen files
    python3 tools/probe-lab/summary.py --calibration film.csv results/a.jsonl

It prints, per TV and per packaging variant (build access): the device inventory, the latest result of
every test case, a suggested CORS grade, and the tune times: P50 and P95 for each kind of change
(loaded in advance and ready, loaded in advance and still loading, from nothing, picked from the
list...), for each step of a tune, and for each start buffer, with the stalls of what was watched; how
often the next channel was ready at a CH+ or CH− change, at its last step and when handed to AVPlay,
and why not; and the time from the app's launch to its first channel, retries included, with the
launches that never played. Every export holds all of a TV's records, so records repeated across
exports are counted once. The suggested grade follows the test plan's rule; the
decision stays with the people reviewing it.

Calibration (docs/TEST-PROTOCOL.md, section 7): a CSV read off a film of the screen with the app's
calibration clock on, one row per change of channel, with the clock as it reads in the first frame
that shows the banner, and in the first frame that shows the new channel's picture. Two columns are
optional: the number under the clock in the banner frame (selection), and the clock in the first
frame where the old picture is gone (black):

    banner,picture,selection,black
    18:02:11.482,18:02:12.517,14,18:02:11.801

A row with a number is matched to the tune with that number whose selection was within 5 s of its
banner; a row without one, to the only tune whose selection was within a second of it. It gives the
time from the selection to the visible picture, and from AVPlay's first playback report to it; with
the black column, when the old picture went and how long the screen stood without a picture. Without
--calibration, results/calibration.csv is read when it is there.
"""

import glob
import json
import math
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
    """The nearest-rank percentile: the smallest value with at least p % of the values at or below it."""
    if not values:
        return None
    s = sorted(values)
    k = max(0, min(len(s) - 1, int(math.ceil(p / 100.0 * len(s))) - 1))
    return s[k]


def median(values):
    if not values:
        return None
    s = sorted(values)
    mid = len(s) // 2
    return s[mid] if len(s) % 2 else round((s[mid - 1] + s[mid]) / 2)


def fmt(v):
    return "—" if v is None else str(v)


def p50_p95(values):
    """"P50 / P95" in ms, or "—" with no values. Under 20 values, P95 is the largest or close to it."""
    values = [v for v in values if v is not None]
    if not values:
        return "—"
    return "%s / %s" % (median(values), percentile(values, 95))


def timing(t, key):
    return (t.get("timing") or {}).get(key)


ZAPS = ("switch", "switch-run")
DAY_MS = 86400000


def kind_of(t):
    """What kind of start a played tune was, for the tables; None for a tune the app made on its own."""
    reason = timing(t, "reason")
    if t.get("startupMs") is not None:
        return "Startup (first channel in Watch)"
    if t.get("channelSwitchMs") is None:
        return None
    preload = timing(t, "preload")
    if preload:
        return READY if preload.get("prepared") else LOADING
    if reason in ZAPS:
        return "CH+/CH−, from nothing"
    if reason == "list":
        return "Picked from the list"
    return "Other choice (OK on a failed channel, way out, back in the app)"


READY = "CH+/CH−, loaded in advance: ready"
LOADING = "CH+/CH−, loaded in advance: still loading"
KINDS = (READY, LOADING, "CH+/CH−, from nothing", "Picked from the list", "Startup (first channel in Watch)",
         "Other choice (OK on a failed channel, way out, back in the app)")

# The aim for a channel ready in advance, from the key to the visible picture (docs/CHANNEL-START.md, step 4).
READY_TARGET_MS = 500

IN_ADVANCE = (("ready", "Ready"), ("loading", "Still loading"), ("missed", "Missed"), ("none", "Not loaded"),
              (None, "Not recorded"))


def selection_ms(t):
    return t.get("startupMs") if t.get("startupMs") is not None else t.get("channelSwitchMs")


def buffer_label(play):
    return "the TV's default" if play is None else "%s s" % play


def time_of_day(text):
    """"18:02:11.482" as ms since midnight; None when it is not a time."""
    try:
        hms, _, frac = text.strip().partition(".")
        h, m, sec = [int(x) for x in hms.split(":")]
        ms = int((frac + "000")[:3]) if frac else 0
        return ((h * 60 + m) * 60 + sec) * 1000 + ms
    except (ValueError, AttributeError):
        return None


def day_diff(a, b):
    """a − b in ms, both times of day, across midnight when nearer."""
    d = (a - b) % DAY_MS
    return d - DAY_MS if d > DAY_MS // 2 else d


def read_calibration(path):
    """The filmed changes: dicts of banner, picture, black (or None) and selection (or None), times as ms of the day."""
    rows = []
    names = ["banner", "picture"]
    with open(path, encoding="utf-8") as f:
        for n, line in enumerate(f):
            cells = [c.strip() for c in line.split(",")]
            if n == 0 and cells and cells[0].lower() == "banner":
                names = [c.lower() for c in cells]
                continue
            row = dict(zip(names, cells))
            banner, picture = time_of_day(row.get("banner", "")), time_of_day(row.get("picture", ""))
            if banner is None or picture is None:
                continue
            number = row.get("selection", "").lstrip("#")
            rows.append({"banner": banner, "picture": picture, "black": time_of_day(row.get("black", "")),
                         "selection": int(number) if number.isdigit() else None})
    return rows


def calibrate(rows, tunes):
    """Each filmed change matched to its tune: (tune, selection → visible ms, first report → visible ms,
    selection → old picture gone ms or None); and the number of rows not matched."""
    matched, unmatched = [], 0
    candidates = [t for t in tunes if timing(t, "selectedWallMs") is not None and timing(t, "firstReportWallMs") is not None]
    for row in rows:
        banner = row["banner"]
        if row["selection"] is not None:
            near = [t for t in candidates if timing(t, "selectionNo") == row["selection"]
                    and abs(day_diff(banner, timing(t, "selectedWallMs") % DAY_MS)) <= 5000]
        else:
            near = [t for t in candidates if abs(day_diff(banner, timing(t, "selectedWallMs") % DAY_MS)) <= 1000]
        if len(near) != 1:
            unmatched += 1
            continue
        t = near[0]
        selected = timing(t, "selectedWallMs") % DAY_MS
        gone = day_diff(row["black"], selected) if row["black"] is not None else None
        matched.append((t, day_diff(row["picture"], selected), day_diff(row["picture"], timing(t, "firstReportWallMs") % DAY_MS), gone))
    return matched, unmatched


def print_tune_tables(tunes, watched, calibration):
    played = [t for t in tunes if t.get("playbackSucceeded") is True]
    by_kind = OrderedDict((k, []) for k in KINDS)
    for t in played:
        k = kind_of(t)
        if k:
            by_kind[k].append(t)
    print("\n**Times to AVPlay's first playback report, P50 / P95 in ms.** Steps are counted from the tune "
          "(the channel handed to AVPlay); the selection is the key press. *Thread late* is the longest a 50 ms timer "
          "ran late from the tune to the first report: a rough sign of the app's own work in the way, not how long "
          "AVPlay's callbacks waited. Read it beside the filmed times, never alone.\n")
    print("| Kind | n | Selection → first report | Close previous | prepareAsync done | First report | Play time moving | Thread late |")
    print("|---|---|---|---|---|---|---|---|")
    for k, rows in by_kind.items():
        if not rows:
            continue
        print("| %s | %d | %s | %s | %s | %s | %s | %s |" % (
            k, len(rows), p50_p95([selection_ms(t) for t in rows]), p50_p95([timing(t, "closePreviousMs") for t in rows]),
            p50_p95([timing(t, "preparedMs") for t in rows]), p50_p95([timing(t, "firstPlaytimeMs") for t in rows]),
            p50_p95([timing(t, "playtimeAdvancedMs") for t in rows]), p50_p95([timing(t, "mainThreadLateMs") for t in rows])))

    buffers = OrderedDict()
    for t in played:
        b = timing(t, "buffer")
        if timing(t, "reason") is None or "buffer" not in (t.get("timing") or {}):
            continue
        buffers.setdefault(b.get("play") if b else None, []).append(t)
    stability = OrderedDict()
    for w in watched:
        if "startBufferS" in w:
            stability.setdefault(w.get("startBufferS"), []).append(w)
    if buffers or stability:
        print("\n**By start buffer.** Starts from nothing (not loaded in advance), and the stalls of what was watched.\n")
        print("| Start buffer | Starts | Selection → first report | Watched | Stalls | Stalls per hour | Rebuffering | Stalls while the next channel loaded |")
        print("|---|---|---|---|---|---|---|---|")
        for play in sorted(set(list(buffers.keys()) + list(stability.keys())), key=lambda v: (v is None, v)):
            starts = [t for t in buffers.get(play, []) if not timing(t, "preload") and kind_of(t)]
            ws = stability.get(play, [])
            watched_ms = sum(w.get("watchedMs") or 0 for w in ws)
            stalls = sum(w.get("rebuffers") or 0 for w in ws)
            rebuffer_ms = sum(w.get("rebufferMs") or 0 for w in ws)
            loading = sum(w.get("stallsWhileLoadingNext") or 0 for w in ws)
            hours = watched_ms / 3600000.0
            print("| %s | %d | %s | %s | %d | %s | %s | %d |" % (
                buffer_label(play), len(starts), p50_p95([selection_ms(t) for t in starts]),
                "%.1f min" % (watched_ms / 60000.0) if ws else "—", stalls,
                "%.1f" % (stalls / hours) if hours > 0 else "—",
                "%.2f %%" % (100.0 * rebuffer_ms / watched_ms) if watched_ms else "—", loading))

    if calibration is not None:
        matched, unmatched = calibrate(calibration, played)
        print("\n**Calibration: the visible picture, from a film of the calibration clock.** %d change(s) matched, %d not "
              "(no tune with its number within 5 s; for a row with no number, no tune or more than one within 1 s of the banner)."
              % (len(matched), unmatched))
        if matched:
            black = any(m[3] is not None for m in matched)
            print("The clock shows when the page drew the frame, a frame or two before it was on screen: these are early by that much at most.\n")
            if black:
                print("| Kind | n | Selection → visible picture | First report → visible picture | Selection → old picture gone | Without a picture |")
                print("|---|---|---|---|---|---|")
            else:
                print("| Kind | n | Selection → visible picture | First report → visible picture |")
                print("|---|---|---|---|")
            groups = OrderedDict((k, []) for k in KINDS)
            groups["Tunes the app made on its own"] = []
            for t, visible, offset, gone in matched:
                groups[kind_of(t) or "Tunes the app made on its own"].append((visible, offset, gone))
            groups["**All**"] = [(m[1], m[2], m[3]) for m in matched]
            for k, rows in groups.items():
                if not rows:
                    continue
                cells = [p50_p95([r[0] for r in rows]), p50_p95([r[1] for r in rows])]
                if black:
                    cells += [p50_p95([r[2] for r in rows]), p50_p95([r[0] - r[2] for r in rows if r[2] is not None])]
                print("| %s | %d | %s |" % (k, len(rows), " | ".join(cells)))
            ready = [r[0] for r in groups[READY]]
            if ready:
                print("\nThe aim for a channel ready in advance is %d ms from the key to the visible picture: P50 %s ms, P95 %s ms here, n=%d." % (
                    READY_TARGET_MS, fmt(median(ready)), fmt(percentile(ready, 95)), len(ready)))


def in_advance_of(t):
    """What was loaded in advance for a tune's channel when it was chosen: (state, why). Older records
    say it only when a preload was used."""
    a = timing(t, "inAdvance")
    if a:
        return a.get("state"), a.get("why")
    preload = timing(t, "preload")
    if preload:
        return ("ready" if preload.get("prepared") else "loading"), None
    return None, None


def share(n, total):
    return "%d (%d %%)" % (n, round(100.0 * n / total)) if total else "0"


def print_in_advance(tunes):
    """How often the next channel was ready at a CH+ or CH− change, played or not: when handed to AVPlay,
    and at the change's last step; and why it was not."""
    changes = OrderedDict((("switch", "One press"), ("switch-run", "Quick run")))
    rows = OrderedDict((k, []) for k in changes)
    for t in tunes:
        reason = timing(t, "reason")
        if reason in rows and not t.get("testId"):
            rows[reason].append(t)
    every = [t for k in rows for t in rows[k]]
    if not every:
        return
    print("\n**The next channel at each CH+ or CH− change, when handed to AVPlay**: ready (prepared), still loading "
          "(it plays once prepared), missed (another channel, or one that had failed, was loaded) or not loaded at all. "
          "Every change, played or not. Its steps are the presses, or a held key's steps, since the last channel handed "
          "to AVPlay: those a quick run passed over are counted, though only its last channel is tuned.\n")
    print("| Change | Changes | Steps | " + " | ".join(label for _, label in IN_ADVANCE) + " |")
    print("|---|---|---|" + "---|" * len(IN_ADVANCE))
    for key, label in list(changes.items()) + [("all", "**All**")]:
        group = every if key == "all" else rows[key]
        if not group:
            continue
        known = [timing(t, "atStep") for t in group if timing(t, "atStep")]
        steps = str(sum(a.get("steps") or 0 for a in known)) + ("" if len(known) == len(group) else " (of %d)" % len(known)) if known else "—"
        states = [in_advance_of(t)[0] for t in group]
        print("| %s | %d | %s | %s |" % (label, len(group), steps, " | ".join(share(states.count(state), len(group)) for state, _ in IN_ADVANCE)))
    whys = OrderedDict()
    for t in every:
        state, why = in_advance_of(t)
        if state in ("missed", "none"):
            k = "%s: %s" % ("Missed" if state == "missed" else "Not loaded", why or "no reason recorded")
            whys[k] = whys.get(k, 0) + 1
    if whys:
        print("\nWhy the channel was not ready:\n")
        for k, n in sorted(whys.items(), key=lambda x: -x[1]):
            print("- %s × %d" % (k, n))
    runs = [t for t in rows["switch-run"] if timing(t, "atStep")]
    if runs:
        labels = dict((state, label.lower()) for state, label in IN_ADVANCE if state)
        pairs = OrderedDict()
        for t in runs:
            k = (labels.get(timing(t, "atStep").get("state"), "not recorded"), labels.get(in_advance_of(t)[0], "not recorded"))
            pairs[k] = pairs.get(k, 0) + 1
        print("\n**Quick runs: the channel at the run's last step, and 400 or 700 ms later, when handed to AVPlay.** "
              "A run still loading at its last step and ready when handed over is one a shorter wait would have found still loading.\n")
        print("| At the last step | When handed to AVPlay | Runs |")
        print("|---|---|---|")
        for (at_step, handed), n in sorted(pairs.items(), key=lambda x: -x[1]):
            print("| %s | %s | %d |" % (at_step, handed, n))


def print_launch(launches):
    """Each launch of the app to its first channel, through its automatic tries, by how its channels came;
    and the launches that never played."""
    if not launches:
        return
    groups = OrderedDict((("saved", []), ("downloaded", []), ("unknown", [])))
    for l in launches:
        lineup = l.get("lineup")
        groups["unknown" if not lineup else "saved" if lineup.get("saved") else "downloaded"].append(l)
    labels = {"saved": "The list saved on the TV", "downloaded": "Downloaded", "unknown": "Not recorded"}
    print("\n**From launch to the first channel, P50 / P95 in ms**, from the page's start, for the launches that played: "
          "the channels asked for once the app has read its settings, the selection once they are in and TV is open, "
          "and the first report of the first try that played, retries included.\n")
    print("| Channels | Launches | Not played | Played after a retry | Page start → channels asked | Channels loaded | "
          "Channels in → selection | Selection → first report | Page start → first report |")
    print("|---|---|---|---|---|---|---|---|---|")
    for k, rows in groups.items():
        if not rows:
            continue
        played = [l for l in rows if l.get("played")]

        def part(l, name):
            lineup = l.get("lineup")
            if not lineup:
                return None
            if name == "asked":
                return lineup.get("askedMs")
            if name == "load":
                return lineup.get("readyMs") - lineup.get("askedMs")
            return l.get("fromPageStartMs") - lineup.get("readyMs") if l.get("fromPageStartMs") is not None else None

        print("| %s | %d | %d | %d | %s | %s | %s | %s | %s |" % (
            labels[k], len(rows), len(rows) - len(played), len([l for l in played if (l.get("tries") or 1) > 1]),
            p50_p95([part(l, "asked") for l in played]), p50_p95([part(l, "load") for l in played]),
            p50_p95([part(l, "selection") for l in played]), p50_p95([l.get("toFirstReportMs") for l in played]),
            p50_p95([l["fromPageStartMs"] + l["toFirstReportMs"] for l in played if l.get("fromPageStartMs") is not None])))
    whys = OrderedDict()
    for l in launches:
        if not l.get("played"):
            k = "%s (after %d tr%s, %s ms)" % (l.get("why") or "no reason recorded", l.get("tries") or 0,
                                               "y" if l.get("tries") == 1 else "ies", fmt(l.get("waitedMs")))
            whys[k] = whys.get(k, 0) + 1
    if whys:
        print("\nLaunches that never played:\n")
        for k, n in whys.items():
            print("- %s × %d" % (k, n))


def print_sound(checks, watched):
    """The audio, for "picture but no sound": each sound check (the yellow key), then each channel's audio."""
    seen = [w for w in watched if "audioTracks" in w]
    if not checks and not seen:
        return
    print("\n**Sound.** Each sound check (the yellow key in Watch), and the audio of what was watched.\n")
    if checks:
        print("| When | Channel | Watched | Audio now | Audio at start | Audio tracks | Changes | AVPlay events |")
        print("|---|---|---|---|---|---|---|---|")
        for c in sorted(checks, key=lambda r: r.get("at") or ""):
            changes = c.get("audioChanges") or []
            print("| %s | %s | %s | %s | %s | %s | %s | %s |" % (
                c.get("at"), c.get("channel"), "%d s" % (c["watchedMs"] // 1000) if c.get("watchedMs") is not None else "—",
                "not said by AVPlay" if c.get("streamsRead") is False else c.get("audio") or "none",
                c.get("audioAtStart") or "none", "; ".join(c.get("audioTracks") or []) or "—",
                "; ".join("%d s: %s → %s" % (x.get("afterMs", 0) // 1000, x.get("from") or "none", x.get("to") or "none") for x in changes) or "—",
                c.get("eventCount", 0)))
        print()
    if seen:
        by_channel = OrderedDict()
        for w in seen:
            by_channel.setdefault(w.get("channel"), []).append(w)
        print("| Channel | Watched | More than one audio track | Audio changed | Ended with no audio |")
        print("|---|---|---|---|---|")
        for channel, ws in by_channel.items():
            print("| %s | %d | %d | %d | %d |" % (
                channel, len(ws), sum(1 for w in ws if len(w.get("audioTracks") or []) > 1),
                sum(1 for w in ws if w.get("audioChanges")),
                # Audio AVPlay never described is unknown, not none.
                sum(1 for w in ws if w.get("audioAtEnd") is None and w.get("audioKnown") is not False)))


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
    args = sys.argv[1:]
    calibration_path = None
    if "--calibration" in args:
        at = args.index("--calibration")
        if at + 1 >= len(args):
            print("--calibration needs a CSV file.")
            return 2
        calibration_path = args[at + 1]
        del args[at:at + 2]
    else:
        default = os.path.join(HERE, "results", "calibration.csv")
        if os.path.exists(default):
            calibration_path = default
    paths = args or sorted(glob.glob(os.path.join(HERE, "results", "*.jsonl")))
    if not paths:
        print("No results: export from the app (Results and export) with the lab running.")
        return 1
    records = read(paths)
    calibration = read_calibration(calibration_path) if calibration_path else None
    groups = OrderedDict()
    devices = {}
    watched = {}
    sound = {}
    for r in records:
        kind = r.get("kind")
        if kind == "device":
            s = r.get("summary") or {}
            devices[s.get("tvModel")] = r
            continue
        if kind == "watched":
            # Earlier versions named neither the TV nor the buffer in these: the stability table leaves them out.
            watched.setdefault(r.get("tvModel") or "unknown TV", []).append(r)
            continue
        if kind == "sound-check":
            sound.setdefault(r.get("tvModel") or "unknown TV", []).append(r)
            continue
        if kind not in ("test", "tune", "launch"):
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
            still = [t for t in tunes if t.get("outcome") == "played" and t.get("playbackSucceeded") is None]
            print("Tunes: %d played, %d failed, %d left before a picture (not counted)." % (len(ok), len(failed), len(tunes) - len(ok) - len(failed) - len(still)))
            if still:
                print("%d more reported playing with a play time that never moved: whether they had a picture is not known (not counted)." % len(still))
            print("Startup (selection to first playback report): median %s ms, P95 %s ms, n=%d." % (fmt(median(starts)), fmt(percentile(starts, 95)), len(starts)))
            print("Switch (selection to first playback report): median %s ms, P95 %s ms, n=%d." % (fmt(median(switches)), fmt(percentile(switches, 95)), len(switches)))
            print("Tune to first playback report (comparable with Android's \"Picture in\"): median %s ms, n=%d." % (fmt(median(pictures)), len(pictures)))
            codes = {}
            for t in failed:
                codes[t.get("errorCode")] = codes.get(t.get("errorCode"), 0) + 1
            if codes:
                print("Failure codes: " + ", ".join("%s × %d" % (k, n) for k, n in sorted(codes.items(), key=lambda x: -x[1])))
            print_tune_tables(tunes, watched.get(model, []), calibration)
            print_in_advance(tunes)
            print_launch([r for r in rows if r.get("kind") == "launch"])
            print_sound(sound.get(model, []), watched.get(model, []))
            print("\nThese times end at AVPlay's first playback report, not a confirmed visible frame; see docs/TEST-PROTOCOL.md.\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
