# MotionTV on Tizen: what to fix for a 1M-TV release

Review of commit `49f68bf` (MotionTV Probe), 2026-12-14, aimed at one question: what must change so
that the app is fast and dependable on about a million Samsung TVs. It combines a reading of every
source file with measurements taken on a real TV through the remote inspector.

**Short version.** The probe's core logic is careful and well tested, and the TV confirmed the big
unknowns in its favour: the packaged app reads a provider's playlist directly (no CORS problem), and
AVPlay plays HLS within 2 s. But the probe was built to measure, not to survive. It never retries,
never recovers a stream that drops, does all heavy work on the UI thread, and gives up before the
player says what went wrong. Those are the things that turn into support tickets and one-star
reviews at a million installs. Sections 3 and 4 list them with file and line; section 6 orders the
work.

## Status: the five critical items are fixed (2026-12-14)

3.1 to 3.5 are fixed in the code, and so are AVPlay's error codes from `prepareAsync`, which used to
be recorded as the generic `InvalidAccessError`. There are 14 new unit tests, 72 in total, and all
of them pass, including the ES5 bundle check. On the test TV:

| Item | How it was checked on the TV | Result |
|---|---|---|
| 3.3 start timeout | channel by host name, with the TV's DNS broken | "Still connecting…", then AVPlay's own `PLAYER_ERROR_CONNECTION_FAILED` at 30 s; P0-03 now records that code instead of `START_TIMEOUT` |
| 3.2 watchdog | live channel relayed through a test proxy, then frozen | `STALLED` detected 8 s after the play time stopped; the TV had about 19 s of video buffered |
| 3.1 reconnect | the same channel, relay restored mid-retry | try 1 (0.6 s wait) failed while the relay was down; try 2 (1.6 s) played, first report 1.9 s; counter reset after 30 s of steady play; automatic tunes excluded from start-up and switch times |
| 3.4 saved list | restart, then Watch | 1,267 channels from the saved list with no download; tuning started 0.6 s after OK. First load: download 0.42 s, sliced reading 0.24 s |
| 3.5 dead ends | code review; no fault injected on the TV | every promise chain in `src/app` now has a failure path, plus a global `unhandledrejection` log |

Not verified on the TV:
- reconnect after a real network loss (the `GATEWAY_*` events);
- background refresh of a saved list over an hour old;
- the Xtream path.

Xtream's `JSON.parse` of the full channel list still runs in one go; removing that needs a Web Worker.

## Update: Movies and Series, and a saved TV guide (2026-12-23)

New in version 1.3.1. **Nothing of it has run on a TV:** it was checked with unit tests and in a desktop
browser with a mock AVPlay only. What it does, and what to check on the TV, is in
docs/parity/05-LIBRARY-AND-GUIDE.md.

**Found by a review of 1.3.1 as published (`91cff7d`), and fixed after it.** Each has a test that fails
without its fix; none has been checked on a TV:

- a film that hung while AVPlay went on reporting the same place was never opened again;
- a film that was playing, and failed for a reason AVPlay does not name, was given up at once. It now has six
  tries; one that never played still has none;
- a place chosen while a film was paused, which the TV never answered, left the waiting dots on for good;
- ⏩ held ran a film to its end within seconds and counted it as watched. A key held is now one press;
- a playlist given another provider's account kept what was watched, and Continue watching then played other
  films. It goes now, unless the provider, or the account, is the same;
- an answer with nothing in it, or a category the search index did not know, showed a category as empty;
- a guide cut short, or cut down, was refused for as long as the one there had more channels, though it had
  nothing left to show;
- the next episode was opened from inside AVPlay's own callback, and the shape a film is shown in was never
  given back to live TV. Whether a TV minds either is not known.

## Update: three ways a channel stayed lost (2026-12-23)

Found by an audit of `d5fd7b9` (version 1.2.0) and fixed with unit tests that fail without the fix. None
has been seen or checked on a TV: they were reproduced against stand-ins for AVPlay.

- **Preloading could keep cutting the channel on**, on a provider that allows one stream and ends the
  older one. The rules, and what is left, are in CHANNEL-START.md ("Losing a channel to the preload").
- **A long stall that refilled was often taken for a hung player.** The watchdog counted from the last
  time the play time moved, before the stall. After 7 s or more of buffering, the channel was started
  again if the play time had not moved by the next second. It now has its 8 s from the end of the stall;
  one that goes in and out of buffering without ever moving is given up after about 45 s.
- **AVPlay's first report was taken for a picture.**
  - A play time that never moved left a black screen with no dots and no try, recorded as a pass. The
    channel is now started again after 8 s, once. Should it stay put again it is left as it is, since a
    stream can report it so with its picture fine, and it is recorded as INCONCLUSIVE.
  - Buffering not over by the first report was not watched. It is now, as a stall is: the dots stay, and
    8 s with no refill start the channel again.
  - A play time still on its way from the channel before could be taken for the new one's, and ended the
    15 s watch on its start. What AVPlay says of playing before `play()` is now dropped.

**To check on the TV:** channels whose tune records have `firstPlaytimeMs` and no `playtimeAdvancedMs`.
Each gets one restart it may not need, if its picture was fine.

## Update: quicker first zaps, and the visible picture measured (2026-12-15)

After an assessment of the switch times against the code, three changes, none yet measured on the TV
(CHANNEL-START.md, step 3):

- the next channel starts loading at the first playback report, about 0.5 s sooner;
- a stall or freeze of the playing channel while the next one loads lets it go, and two stalls or
  one freeze stop preloading until the app restarts: the automatic fallback for TVs where the second
  player hurts the first;
- an opt-in third value of *Next channel in advance* also loads the neighbour after a channel picked
  from the list, so that the first CH+ or CH− after it is quick.

For phase 2, Setup's *Calibration clock* and `npm run summary` give the time from the key to the
visible picture, P50 and P95, from a film of the screen (TEST-PROTOCOL.md sections 7 and 7b).

**Not verified on the TV:** all three changes, the clock's legibility on film, and the stall rules
while a preload loads.

## Update: playback follows Android MotionTV (2026-12-14)

Recovery, buffering and the zapping screen now follow FluxTV (Android MotionTV), whose values are in
`src/core/recovery.ts` with their FluxTV names. This replaces the reconnect and timeout rules of the
table above: 4 tries at 1, 2, 4 and 8 s, a 35 s start limit with "Still connecting…" at 8 s, and
only a channel that had played being retried.

**Tries.**
- Any channel that fails, to start or later, is tried again after 1, 2, 4, 8, 15 and 15 s. Each wait
  keeps its jitter: it is drawn between half and all of its value.
- A channel the provider does not have (`NO_SUCH_FILE`, `INVALID_URI`), or whose stream does not
  play, gets two tries.
- The count starts over after 20 s of play without a stall.
- A live stream that ends after 10 s of play is reconnected at once.

**Timeouts.**
- No picture 15 s after the open: started again. The AVPlay check keeps 35 s and no retry, so that
  it records AVPlay's own code.
- A stall gets 8 s, more while AVPlay's buffering percentage rises, and 30 s at most.
- A play time stuck for 8 s outside a stall counts as a hung player.

**When the tries run out:**
- FluxTV's notice card shows the problem in FluxTV's words, then OK and ▲ ▼.
- The channel is tried again every 30 s while Watch is on screen.

**The network.**
- A channel lost while the TV is offline waits without spending tries, and says "No network
  connection." It plays as soon as the gateway is back.
- The corner says "No network connection" after 3 s offline.
- It says "Slow connection" after 3 stalls of 1 s or more within 2 minutes.

**Resources.**
- One timer per tune, plus the wait for a try.
- Leaving Watch, or the app hidden, stops every timer and frees the player, which also ends the
  provider connection. A step of a quick zap that falls due while hidden plays nothing.
- Records are saved once changes pause for 4 s, at most every 30 s, and on hide. Results and log
  are written separately, so a log line never rewrites the results. A full store of results is
  about 2.6 MB, some 130 ms of the main thread. It used to be written every 2 s during zapping.

**Checked.**
- 13 new controller tests drive the playback against a stand-in AVPlay on a hand-moved clock;
  97 tests pass in all.
- On the TV, a dead channel (Télé Maroc) got its six jittered tries (waits of up to 12.2 s), then the card
  with dots, then a quiet try every 32 s or so.
- The zapping cue and its timings are in CHANNEL-START.md.

**Then the next channel in advance (same day, the owner's decision).** While the viewer zaps, a
second AVPlay player loads the next channel the same way. Where the provider allows a second
connection, CH+ and CH− now show the next channel's first report 0.5 to 0.6 s after the key, against
about 3.1 s. The rules, and the change to the protocol, are in TEST-PROTOCOL.md section 7a; the
measurements are in CHANNEL-START.md. 15 more unit tests: 112 in all.

**Not verified on the TV:**
- the preload on 2018 to 2020 models, and with an Xtream account;
- the stall rules on a real stall;
- the network notices;
- hiding the app mid-zap.

## Update: why a channel does not play, as Android MotionTV says it (2026-12-14)

A channel that does not respond is now sorted and said as FluxTV sorts and says it
(`playback/ErrorMapper.kt`, `RecoveryPolicy.kt`, `ui/easymode/Reconnecting.kt`): the same nine
problems, the same words, the same retry budgets and the same screens. The code is in
`src/core/recovery.ts` (`mapFailure`), `src/platform/streamAnswer.ts` and `src/app/ui.ts`.

**AVPlay names fewer causes than Media3, measured on the test TV.** It reports all of these as
`PLAYER_ERROR_CONNECTION_FAILED`, after about 2.5 s:
- an HTTP 403, 404, 458 or 503;
- a host that does not answer (after 18 s);
- a name that does not resolve.

An empty answer gave `NOT_SUPPORTED_FORMAT`, and an HTML page `NOT_SUPPORTED_FILE`; both were
followed by `CONNECTION_FAILED` too. FluxTV gets the HTTP status from Media3, so to tell the cases
apart this app asks the provider itself:

- **When.** After a channel fails to start, once the player has closed its connection.
- **How.** One plain GET of the channel's address, reading at most 512 bytes and then aborted.
- **Measured.** The page reads the status and the provider's words without CORS headers and through
  redirects, in about 20 ms. A live stream is let go about 25 ms after its first packet.

The rules for this request are in TEST-PROTOCOL.md section 7a.

| The provider's answer | Problem | Quick tries | On screen once they are used up |
|---|---|---|---|
| 401, 402, 403, 429, 458, 509 | refused | 6 | "The provider refused this channel." with dots; the hint names the screen limit when the answer does, else what the account's sign-in says |
| 404, 410 | gone | 2 | "The provider does not have this channel.", still, with OK to the way out |
| another error status, or success with nothing in it | unavailable | 2 | "This channel is not on right now.", still, with OK to the way out |
| success with a page where the stream should be | unavailable | 6 | as above |
| no answer, or a stream | AVPlay's code says: connection, stream (`NOT_SUPPORTED_*`, 2 tries) or other | 6 or 2 | "The connection to this channel keeps failing." and the others, with dots |

**What does not ask the provider:**
- a protected stream (`cannot-play`: no tries, "This TV can't play this channel.");
- a malformed address;
- a TV with no network: the failure is "No network connection." and waits for the network;
- a channel that had played: its next try asks.

**While a channel is tried again,** the middle of the screen shows the reason's icon, the moving
dots, and FluxTV's message. That is "Connection interrupted. Trying again…", "The channel is not
coming through. Trying again…" or "The channel is not playing. Trying again…". It stays through the
try until the picture comes. A provider's answer that the channel is not on gets its two tries with
the dots alone, as on Android: the screen saying so follows within seconds.

**Once the tries are used up,** FluxTV's reconnecting screen shows:
- the channel's logo, number and name;
- the dots and "Reconnecting…" while MotionTV brings the channel back by itself;
- or, for a channel that is not on or cannot play, the reason's icon and title, still;
- the reason in small print at the bottom.

For a channel that is not on, OK goes to the way out: another version of the same channel ("ARRABIAA
HD" for "ARRABIAA FHD", `src/core/channelVersions.ts`), or else the channel watched before. ▲ ▼
change channel as always. The previous card overlapped its own text on the TV: the Setup screens'
absolutely placed `.hint` style reached it. The new screen uses classes of its own.

**A refusal asks the account.** On an Xtream account, MotionTV signs in again (at most every 30 min),
as Android's playlist reload does, and the hint says what the sign-in found. That is the account's
status, an ended subscription, or every screen in use, in Android's words.

**Checked.**
- On the test TV, before the change: what AVPlay and the page's request report for each case,
  against a local server answering 403, 404, 458, 503, empty, HTML, a redirect, a held answer and a
  live stream.
- 25 new tests (137 in all) cover the reading of answers, the mapping, the budgets, the messages and
  their timing, the order of release and request, the account hint, and the version matching.
- The screens, rendered with the app's stylesheet, in a desktop browser.

**Checked on the test TV (2026-12-15),** with test channels answered by a local server and the
real list (1,274 channels, an M3U link):

| The channel | What the TV did |
|---|---|
| 458 with "max connections" | Dots and "The channel is not coming through. Trying again…" with the padlock, all six tries; then "Reconnecting…" with "The provider refused this channel. The provider says the subscription's screen limit is reached." Checked by eye: nothing overlaps. |
| 401 | The same tries and screen; the hint says the provider did not say why. |
| 404, missing "Arryadia HD" | Two quiet tries (the dots alone), then "The provider does not have this channel." with "OK Watch 3 · Arryadia": OK played Arryadia 2 s later. |
| Empty answer | Not on: "This channel is not on right now." with "OK Back to" the channel before, after 3.5 s. |
| HTML page | "The channel is not coming through. Trying again…", as Android says for a page. |
| No such host | "Connection interrupted. Trying again…" with the faint Wi-Fi icon. |
| Télé Maroc, really dead | The provider answers 200 with a stream that AVPlay cannot open: "Connection interrupted", then "The connection to this channel keeps failing." |

The account check after a refusal was not reached: the TV's provider is an M3U link with no Xtream
account in it, so there is no account to ask.

**Found on the TV and fixed:** a channel left failing was tried again every 30 s, and every try wrote
its tune, the provider's answer and three log lines again. The records keep the last 1,500 results
and 600 log lines, so a TV left on a dead channel lost all of its other log within the hour, and its
other results within six, and saved them to storage every 30 s meanwhile. As FluxTV's `failAndKeepTrying` does, a background try that
fails as the last try did is now counted, not written: a change of cause is written ("Still not
playing … after N background tries"), and so is the channel coming back ("… plays again after N
background tries"). On the TV, 3 background tries in 112 s wrote nothing.

## 1. The test TV

| | |
|---|---|
| Model | UA55AU7000UXMV (2021), firmware T-KSU2EUABC-2310.0 |
| Platform | Tizen 6.0, Chromium 76.0.3809.146, AVPlay 6.0, armv7 |
| Network | Ethernet; DNS set by hand to 192.168.20.1, which does not answer (see 2.1) |
| Build | `MotionTVProbe-all.wgt`, access variant `all`, signed with the `TvTest` Tizen profile |
| Provider | the owner's public M3U: 394 KB, 1,267 channels, 1,222 HLS, 4 DASH |

The app was launched in debug mode so that it could be driven and read from a computer. That adds
no work to the app's own code paths, but launch times measured that way are indicative only.

## 2. What the TV showed

### 2.1 AVPlay and the browser do not share a network stack

This is the most important finding, and it was found by accident.

| Stream | Addressed by | AVPlay result |
|---|---|---|
| 2M (HTTP HLS) | IP address | **prepared in 1.84 s, first playback report 1.86 s**, stop+close 148 ms |
| Arirang, Akamai (HTTP) | host name | `PLAYER_ERROR_CONNECTION_FAILED` after **30.0 s** |
| MDL, Wowza (HTTP) | host name | same, 30.0 s |
| Al Aoula, Cloudflare Workers (HTTPS) | host name | same, 30.0 s |
| mux.dev test stream (HTTPS) | host name | same, 30.0 s |
| Lab redirect, then Apple's reference (HTTPS) | IP, then host name | reached the lab, then failed at 30.0 s |

The TV's DNS server is set by hand to 192.168.20.1 instead of the router (192.168.2.1), and nothing
answers there. AVPlay's resolver tries three times, 10 s apart (the lab's log shows the three
retries), then reports `CONNECTION_FAILED`. The browser engine, on the same TV and the same setting,
falls back after about 5 s and works: every first request to a new host took 5.2 to 5.5 s.

What this means for the product:

- **Real homes have broken networks, and the player fails differently from the page.** A menu that
  loads and a playlist that downloads prove nothing about playback. The app must diagnose player
  failures on their own (section 4.4).
- **The app hid the real error.** The probe stops waiting after 15 s (`START_TIMEOUT`), before AVPlay
  reports its error at 30 s, so phase 0 recorded P0-03 as "no picture after 15 s" instead of
  "connection failed". A user would have been told nothing useful.
- **Every new host costs 5 s in the browser too** on such a network: playlist, EPG, logos.

### 2.2 Phase 0 and phase 1

- **Phase 0:** 5 of 6 passed. P0-03 (reference HLS) failed for the DNS reason above.
  - P0-01: ready in 1.9 s (2.6 s on the first launch).
  - P0-02: inventory read. Chromium version not read (3.13).
  - P0-04 and P0-05: passed.
  - P0-06: all seven keys registered.
- **Phase 1:** every case that could run passed, except two that were expected to fail.
  - Lab and provider M3U, with and without CORS headers, read through XHR, fetch and the Download
    API: **no CORS barrier at all** in a packaged app with `<access origin="*">`.
  - User-Agent and Referer cannot be set from XHR (the server answered 403); the **Download API can
    send them** (200). Providers that check either header need the Download API path (3.6).
  - Redirects 301, 302, 307 and 308, cross-origin and http→https: all followed.
  - Wrong, expired and banned accounts and HTTP 403 were all named correctly.
  - Unknown host failed in 53 ms, an unreachable address in 1.27 s, a silent server timed out at 15 s.
    The screen never stalled more than 1 ms.
  - Expired, self-signed, wrong-host and untrusted-root certificates refused; the valid one accepted.
  - The first Download API request **froze the screen for 278 ms**; later ones, including the
    394 KB playlist, froze nothing measurable (3.6).
  - No Xtream account was configured, so the provider Xtream cases were not run.

**G1 for this TV, M3U path: GO.** It still needs a second TV, an Xtream account and three runs, as
the protocol asks.

## 3. Defects in the current code

Severity: **Critical**, would fail for many users at scale; **High**, visible slowness or a failure
in common conditions; **Medium**, a correctness or efficiency problem; **Low**, cosmetic or
diagnostic.

### Critical

**3.1 A stream that stops never comes back.** `src/app/playback.ts:211-221`, `src/app/main.ts:146-158`
- On `onerror` during playback, the app marks the tune failed and stops there, with no retry.
- On `onstreamcompleted`, which means "the live stream ended", it does the same.
- When the network comes back, the change is only logged.
- Live IPTV streams drop all the time: provider restarts, CDN failover, Wi-Fi blips. Every drop
  leaves a black screen until the viewer presses OK.
- **Fix:** reconnect automatically with backoff and jitter (for example 1, 2, 4 and 8 s, then give
  up and say why). Also retune when the network listener reports "connected" again, and when the
  app becomes visible.

**3.2 No watchdog for a frozen picture or endless buffering.** `src/app/playback.ts:194-210`
- If the play time stops moving without `onbufferingstart`, nothing notices. Decoders do stall
  this way.
- The same is true if `onbufferingstart` never gets its `onbufferingcomplete`.
- **Fix:** a watchdog that compares the play time every second. No progress for about 8 s while
  PLAYING, or buffering for more than about 15 s, should retune (3.1).

**3.3 The start timeout is shorter than AVPlay's own, and kills the evidence.** `src/app/playback.ts:20,136-141`
- `START_TIMEOUT_MS = 15000` stops the player, so AVPlay's error at 30 s is never heard (2.1).
- It also kills slow but healthy starts. Some providers take more than 15 s to send the first
  segment.
- **Fix:** keep the attempt alive until AVPlay answers or a hard limit of about 35 s.
  - At about 8 s, show "Still connecting…".
  - Record AVPlay's error code, not a timeout of our own.
  - Use the timeout only to decide what to tell the viewer, never to destroy the diagnosis.

**3.4 Whole playlists are downloaded and parsed on the UI thread, on every start, with no cache.**
`src/app/sources.ts:91-103,105-143`, `src/core/m3u.ts:97-206`, `src/core/xtream.ts:211-217`, `src/app/ui.ts:727-746`
- 1,267 channels is small. Commercial Xtream panels often list tens of thousands of live entries,
  and M3U files of 10 MB and more are common.
- The text arrives as one `responseText` string (twice its size in memory, in UTF-16). For Xtream,
  `JSON.parse` builds the whole tree, and the parse runs in one synchronous loop.
- On a 2017 to 2019 TV that means seconds of frozen screen, and possibly the web app being killed
  for memory.
- Because nothing is cached, every one of a million launches downloads the full list again from
  the provider.
- **Fix:**
  - Cache the parsed channel list (IndexedDB, or `tizen.filesystem` on old engines) and show it at
    once.
  - Revalidate in the background with `If-None-Match` / `If-Modified-Since`.
  - Parse in a Web Worker (Tizen 3+), or in slices of about 8 ms that yield to the UI.
  - Keep a compact channel record and cap the list size with a clear message.

**3.5 A failure inside channel loading leaves Watch stuck forever.** `src/app/ui.ts:733-746`, `src/app/main.ts:160-163`
- `loadChannels(...).then(...)` has no `.catch`. If anything throws, `loading` stays `true`, the
  screen says "Loading channels…" for good, and `load()` refuses to run again.
- `window.onerror` only logs, and there is no `unhandledrejection` handler (Chromium 76 has one).
- **Fix:** catch and recover on every promise chain. Reset the state machine on failure, and show
  an error with a retry.

### High

**3.6 Fetch fallbacks and limits are too slow or too narrow.** `src/app/sources.ts:42-56`, `src/platform/http.ts:293-313`
- **Worst case is a two-minute blank screen.** A request gets 60 s through XHR, then 60 s more
  through the Download API, with no cancel.
- **The fallback only fires on status 0.** A provider that answers 403 because of the User-Agent or
  Referer never gets the Download API, which works for exactly that case (2.2).
- **File reads block the UI.** The Download API's file is read with the synchronous
  `openFile().readString()`. The first use froze the screen for 278 ms; a 394 KB read did not
  measurably. The cost grows with size, so measure a 20 MB list before relying on this path.
- **Fix:**
  - Use separate limits for connect / first byte / total, for example 10 / 15 / 45 s.
  - Fall back on 401, 403 and status 0 alike, using the playlist's own headers.
  - Read files asynchronously, in chunks.

**3.7 Every key press waits at least 60 ms, then redraws the whole screen.** `src/app/ui.ts:60-72`
- `refresh()` defers drawing with `setTimeout(draw, 60)`.
- `draw()` replaces the whole screen with `innerHTML`, so moving the focus rebuilds every node and
  repaints 1920×1080.
- On low-end TVs this is the difference between a list that follows the remote and one that lags.
- **Fix:**
  - Draw on `requestAnimationFrame`.
  - Keep a screen's DOM and move the focus with a class change.
  - Update only the list rows that change.

**3.8 Changing channel blocks before the banner appears.** `src/app/ui.ts:749-758`, `src/platform/avplay.ts:60-83`
- `tune()` calls `playback.play()`, which runs `stop()` and `close()` synchronously (25 to 148 ms
  measured here, much more on older models), and only then schedules the banner.
- **Fix:** show the banner first, then hand the tune to the player on the next frame.

**3.9 Records and the log are rewritten to localStorage every 2 s, on the UI thread.** `src/app/records.ts:79-118`
- Up to 1,500 records, each tune carrying up to 80 signal lines, plus 600 log lines are serialized
  with `JSON.stringify` at every change. That is several MB, synchronously.
- Tizen's localStorage quota is small. On overflow, half the history is dropped silently.
- Every log line also triggers a redraw of non-Watch screens (`src/app/ui.ts:969-971`).
- **Fix:**
  - In the product, keep a small ring buffer.
  - Write it when idle and append-only (IndexedDB).
  - Send aggregated telemetry instead (5.2).

**3.10 Timers that never stop.** `src/app/nettests.ts:60-65`, `src/app/records.ts:115`
- The NET-08 heartbeat runs every 100 ms from the moment the app loads, including during playback:
  ten wake-ups a second for nothing.
- **Fix:** remove it from the product, or run it only during a test.

**3.11 Release signing and packaging.** `tools/package.sh`
- The build is signed with a Tizen certificate (`TvTest`). Store distribution needs a Samsung
  distributor certificate and Seller Office submission.
- `package.sh` packages `app/config.local.json` (credentials) when it exists. A release build must
  refuse to include it.

### Medium

**3.12 Channel identity collides.** `src/app/sources.ts:61`
- `key = name + '#' + group`. Duplicate names in one group, which are common in IPTV lists, share a
  key.
- The last-channel resume then picks the wrong one, and attempt counters merge.
- **Fix:** key on the stream URL, or on `tvg-id` plus the position.

**3.13 Linear searches on every list open.** `src/app/ui.ts:819-829`
- `categoryOf` scans every category's members with `indexOf`.
- **Fix:** precompute index→category and index→position once per load.

**3.14 A fixed User-Agent on every stream.** `src/app/settings.ts:41`, `src/platform/avplay.ts:135-143`
- `MotionTV/1.0` replaces AVPlay's own agent (`samsung-agent/1.1`) on every stream. Some CDNs and
  panels block unknown agents.
- **Fix:** send a custom agent only when the playlist asks for one. Otherwise make it a remote
  setting, so it can be changed without a release.

**3.15 Unminified 205 KB bundle.** `tools/bundle.js`
- It is parsed and compiled on every launch.
- **Fix:** minify to ES5 (terser with `ecma: 5`), which should roughly halve it.

**3.16 Credentials in plain localStorage.** `src/app/settings.ts:62-64`
- Tizen keeps localStorage per app, so this is acceptable. The redaction in records and exports
  must stay in the product.

### Low

**3.17 Chromium version never detected.** `src/platform/device.ts:110`
- Tizen 6's user agent has `76.0.3809.146/6.0 TV Safari`, with no `Chrome/` token, so every record
  says "Chromium ?".

**3.18 Home footer stale after the first start.** `src/app/main.ts:168`
- It showed "Provider: none set" after `config.local.json` had set it. No `ui.refresh()` follows the
  import.

**3.19 Hidden while testing.** `src/app/main.ts:136-144`
- On hide, only Watch stops the player; a P0-03 run keeps AVPlay open in the background.

## 4. What the product needs that the probe left out

The probe deliberately has no EPG, VOD or polish (README). These are the parts that decide
performance and reliability at scale.

### 4.1 One playback engine, as a state machine

- **States:** idle → opening → preparing → playing ⇄ rebuffering → error → retrying.
- **AVPlay calls:** one owner of AVPlay, with calls serialized (never `open` while a `close` is in
  progress). Keep the probe's "latest tune wins".
- **Recovery:** 3.1 to 3.3 built in, plus failover to an alternate URL when a playlist lists one.
- **Leaving the app:** on hide, stop and release (as now); on show, retune. Test multitasking resume
  on every model year.
- **Bitrate:** cap it on slow networks through AVPlay's streaming properties, after measuring what
  each firmware accepts.
- **Endurance:** 24-hour playback without memory growth, checked with heap snapshots through the
  inspector.

### 4.2 One network layer

- Per-phase timeouts, retries with exponential backoff and **full jitter**, and `Retry-After`
  honoured.
- A circuit breaker per provider host.
- Offline detection from `webapis.network`, and request de-duplication.
- **Why jitter matters at this scale:** a million TVs turned on around 8 pm, or reconnecting after
  a provider outage, retry in lockstep unless each one waits a random time. Lockstep retries are a
  self-inflicted DDoS on the provider and on any backend you run.
- Background refreshes of playlists and EPG need randomized schedules for the same reason.

### 4.3 Data that fits a TV

- **Channel list:** cached and revalidated, as in 3.4.
- **EPG:** the owner's playlist already names an `epg.xml.gz`. XMLTV files run from 10 to 200 MB,
  and Chromium 76 has no `DecompressionStream`. **Never parse a full XMLTV on the TV.** Pre-process
  it on a server into small per-channel, per-day JSON behind a CDN, and fetch only the visible
  window.
- **Logos:** lazy-load only visible rows, cache them, and use a placeholder on failure. The
  playlist's logos come from many hosts, which is the 5 s DNS cost from 2.1 again for each new one.

### 4.4 Diagnosis the viewer can act on

- **Telling the cases apart.** The DNS case shows the app must distinguish "your provider is down"
  from "your TV's network is broken" from "this channel's format is not supported". The tools for
  this exist:
  - `webapis.network.getDns()` and `isConnectedToGateway()`;
  - a timed fetch to a known host;
  - the browser succeeding where AVPlay fails on the same host.
- **Saying it plainly**, for example: "The TV's DNS server (192.168.20.1) does not answer. Settings ›
  General › Network › IP Settings › DNS: Obtain automatically."
- **Error codes:** map every AVPlay code to a message and a next step, and keep the probe's habit of
  recording the platform's own code. *Done for channels on 2026-12-14, as Android MotionTV does it:
  see "Update: why a channel does not play" above.*

### 4.5 Model-year coverage

- The app targets Tizen 3.0 (2017, Chromium 47) to the current year. The probe's ES5 discipline is
  right; keep the `tests/compat.test.js` gate.
- Test on at least one TV per model year, and the lowest-memory model of each year.
- AVPlay behaviour, key codes, memory limits and certificate stores differ between years.

## 5. Running a million installs

### 5.1 Release

- Samsung certificate, Seller Office submission, and Samsung's app certification checklist. Check
  the current requirements on developer.samsung.com: launch time, Back and Exit behaviour,
  multitasking resume and memory are the usual reasons for rejection.
- **Remote configuration** with kill switches for risky behaviour: buffer sizes, User-Agent,
  fallbacks, refresh intervals. A bad default can then be turned off within hours instead of
  waiting for a store review.
- **Licence:** `m3u.ts`, `steps.ts` and `streamRequest.ts` are ports of FluxTV code, which is GPL v3
  (README). Distributing a derivative to a million TVs has GPL obligations. That is the owner's
  decision, and it should be made before release.
- **Content:** the app must keep shipping no channels of its own (the viewer brings the playlist).
  IPTV players get extra scrutiny in store review.

### 5.2 Telemetry

- **Aggregate on the TV, send small batches, and sample.** A million TVs sending every record would
  be a large and pointless bill.
- **Watch these numbers:**
  - launch-to-ready p50/p95;
  - time to first playback report p50/p95;
  - tune failure rate by AVPlay code, model year and firmware;
  - rebuffers per hour;
  - crashes and unhandled errors.
- **Keep the probe's redaction rules:** no credentials, no full provider URLs.

### 5.3 Tests the probe does not have yet

- **Zapping:** 1,000 channel changes in a row with no player lock-up (TV players are prone to
  wedging under rapid open/close; the 400 ms step debounce helps).
- **Network chaos:**
  - cable pulled and restored;
  - DNS broken, as on this TV;
  - captive portal;
  - provider returning 5xx;
  - provider slow to first byte.
- **Lifecycle:** suspend/resume loops, and power off during playback.
- **Scale:** a 50,000-channel playlist on the oldest supported TV.

## 6. Suggested order of work

1. **Playback reliability:** 3.1, 3.2, 3.3 and 3.5. These decide whether the app keeps a picture on
   screen.
2. **Large lists without freezing:** 3.4, 3.6 and 3.9. They decide whether real provider accounts
   work at all.
3. **Responsiveness:** 3.7, 3.8, 3.10 and 3.13.
4. **Diagnosis and telemetry:** 4.4 and 5.2, before the first public release, not after.
5. **Release plumbing:** 3.11, the licence decision, remote configuration and the device matrix.
6. **Finish G1** with a second TV and an Xtream account, then phase 2 (AV-01…15). Phase 2 will add
   the playback numbers this review could not get on a TV whose DNS was broken.
