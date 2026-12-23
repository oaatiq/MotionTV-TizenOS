# Test protocol: phases 0 and 1, up to gate G1

This document covers phases 0 and 1 of the MotionTV Tizen AVPlay PoC test plan. Phases 2 to 5 start
only after the G1 results have been reviewed.

Every result is a measurement made on a TV. Nothing below is an estimate. A desktop browser does not
behave like a packaged Tizen app and proves nothing here.

## 1. Equipment

- **The two Samsung TVs**, each installed with `MotionTVProbe-all.wgt`, the developer build (see
  README, "Install on a TV"): `MOTIONTV_FLAVOUR=developer npm run package`. The viewer build,
  `MotionTV-all.wgt`, has none of the probe's screens. Use the same build on both TVs. The build
  variant is shown at the top of every screen. *Watch* below is the home screen's *Watch TV*:
  MotionTV's own Live TV, with the measurements this protocol reads.
- **A computer on the same network**, running the lab:

  ```bash
  python3 tools/probe-lab/lab.py
  ```

  The lab prints the address to enter in Setup → *Lab address*, for example
  `http://192.168.1.20:8765`. It uses that port and the next one; allow both through the computer's
  firewall.
- **The provider accounts that already work on Android MotionTV:** at least one M3U link and one
  Xtream account, if you have both. Most providers send no CORS headers, which is exactly the case
  to test.

## 2. Device inventory and compatibility matrix

Fill in one column per TV. The app shows these values under *Device inventory*. The export holds
them too, and `npm run summary` prints them.

| | TV A | TV B |
|---|---|---|
| Model (real model) | | |
| Model year (from the Tizen version) | | |
| Firmware | | |
| Tizen version | | |
| Chromium version | | |
| AVPlay version | | |
| Connection (wired or Wi-Fi), router | | |
| Build access variant(s) tested | | |
| P0 result (all PASS?) | | |
| CORS grade (section 5) | | |
| G1 verdict | | |

## 3. Phase 0 (P0-01…06)

On each TV, choose *Phase 0 checks* → *Run all*.

| Check | Passes when | Notes |
|---|---|---|
| P0-01 | the app is ready within 10 s of launch | measured from navigation start |
| P0-02 | model, firmware and Tizen version are all readable | the DUID, IP, MAC and SSID are never read |
| P0-03 | the reference HLS stream (H.264 + AAC) gives a picture within 20 s | the picture shows for 6 s; check that it is really visible |
| P0-04 | `performance.now()` never goes backwards | its resolution is recorded |
| P0-05 | records survive in localStorage | quit the app, open it again, check *Results* |
| P0-06 | CH+ and CH− are registered | press them in *Watch* to confirm |

Phase 0 deliverables: the installed `.wgt`, these steps, an export (section 6) and the filled-in
matrix (section 2).

## 4. Phase 1 (NET-00…09)

1. Start the lab. On the TV, set *Lab address*, then the provider (or package `config.local.json`).
2. Choose *Phase 1 tests* → *Run all*. It takes about a minute: three cases wait out their time limit.
3. Run the whole set three times on each TV, so that every case has three attempts.
4. Repeat on Wi-Fi if the TV was wired, or the other way round, if you can.
5. Go to *Results and export* → *Export every record to the lab*.

What each test does:

- **NET-00:** checks that the lab can explain the other tests. If it fails, fix the network before
  going on.
- **NET-01 and NET-02:** HTTPS and HTTP M3U, using a public list, the lab and your provider.
- **NET-03 and NET-04:** Xtream sign-in and the channel list, against the lab's mock panel (on the
  next port, so a different origin) and against your provider.
- **NET-05:** the CORS experiment (section 5).
- **NET-06:** redirects 301, 302, 307 and 308 on the same server; 302 to another origin; and 302
  from http to https.
- **NET-07:** a wrong password, an expired account, a banned account, and a 403. The app must say
  which one it is.
- **NET-08:** an unknown host, an address that never connects, and a server that never answers.
  Each must fail within 17 s, with the screen never freezing for more than 1 s ("Screen stalled" in
  the detail panel).
- **NET-09:** expired, self-signed, wrong-host and untrusted-root certificates must be refused. A
  valid certificate must be accepted, as the control.

Every case also records its HTTP status, whether the request reached the server, the error, and the
time taken. The detail panel on the right shows them.

## 5. The CORS experiment

The test plan names three configurations, and the cases that cover them are:

| Configuration | Cases |
|---|---|
| Permissive CORS | `NET-05 permissive-cors/xhr`, `/fetch` |
| A provider without CORS | `NET-05 no-cors/*` (the lab), `provider-m3u/*` and `provider-xtream/*` (your provider) |
| Authentication or custom headers | `basic-auth/*`, `token-header/*`, `user-agent/*`, `referer/*` |

For each request the record answers the plan's questions:

- **HTTP status:** `httpStatus`. A 0 means the page was not allowed to read the answer.
- **Did the request reach the server?** `reachedServer` is `yes`, `preflight-only`, `no` or
  `unknown`. The lab answers this for its own requests. For your provider it stays `unknown`, and
  the `fetch-opaque` case stands in: it passes only if the server answered.
- **The error:** `detail` and `data.error`.
- **Before or after the response?** `outcome` is one of `ok`, `blocked-after-response` (reached and
  answered, then hidden from the app), `blocked-at-preflight`, `failed-reach-unknown`, `timeout`
  or `not-available`.
- **Do privileges or configuration change the result?** Build the other two variants and run NET-05
  again:

  ```bash
  MOTIONTV_FLAVOUR=developer tools/package.sh none
  ```

  ```bash
  MOTIONTV_FLAVOUR=developer tools/package.sh http://<lab IP>:8765
  ```

  Each record carries `buildAccess`, so the variants can be compared.
- **Which headers survived?** `data.headersArrived` shows which of User-Agent, Referer and
  `X-Probe-Token` reached the lab. A browser refuses to set the first two from XHR. Whether a
  packaged TV app may set them is part of what this test finds out.

**Grade, per TV, following the plan.** `npm run summary` suggests one; the decision is yours.

- **Pass:** XHR or fetch reads the provider's M3U or Xtream answer directly.
- **Conditional pass:** only a device-local or platform alternative reads it, for example the Tizen
  Download API.
- **Fail:** nothing on the TV reads it, so a relay would be needed. Per the plan, document the
  failure and get approval before any relay is introduced.

## 6. Results

*Results and export* sends every record to the lab, which saves it as
`tools/probe-lab/results/<date>-<model>.jsonl`. To get the tables for the review:

```bash
npm run summary
```

A test record has the plan's fields: `testId`, `platform`, `tvModel`, `firmware`, `attempt`,
`result`, plus the case, the method, the target with credentials removed, the outcome and the
timing.

A tune record (from *Watch* and P0-03) adds `streamType`, `codec`, `startupMs`, `channelSwitchMs`,
`playbackSucceeded` and `errorCode`.

Do not share screenshots of Setup, and check any export before sharing it: provider host names are
kept, because they are needed to interpret the results.

## 7. Measurements and their uncertainty

Every time the app records ends at **AVPlay's first playback report**: the first `oncurrentplaytime`
callback after `play()`, confirmed once the play time advances. Samsung documents that callback as
the current playback time, not as a visible frame, and AVPlay documents no first-frame event. Until
the calibration below is done, these are "time to first playback report", not "time to first
picture".

- **Startup (`startupMs`):** from pressing OK (or entering *Watch*) to the first playback report of
  the first channel.
- **Switch (`channelSwitchMs`):** from the channel key (or OK in the list) to the first playback
  report of the new channel. After several quick presses, the time is measured from the last one,
  as on Android.
- **Tune to first report (`firstReportFromTuneMs`):** from handing the channel to AVPlay to the first
  playback report. This is the figure to compare with Android MotionTV's "Picture in".
- **Steps of each tune (`timing`):** selection to tune, closing the previous channel,
  `prepareAsync()` completed (`preparedMs`), `play()` called (`playCalledMs`), first playback report
  (`firstPlaytimeMs`), and play time advancing (`playtimeAdvancedMs`). All are on the monotonic
  clock, measured from the tune.
- **Failure rate:** failed tunes divided by all tunes. A channel left before playback was reported
  is neither a success nor a failure, and is not counted. Nor is one whose play time never moved from
  the first report, once it has been started again (`result` INCONCLUSIVE): the summary counts those apart.

**Calibration (phase 2), the only measure of what the viewer sees.** Film the remote and the screen
together at high frame rate, and count the frames from the key press to the first visible frame of
the new channel. Compare that with the recorded time for the same tune, on both TVs and for both HLS
and `.ts` streams.

The calibration clock does the counting. Setup → *Calibration clock* shows the UTC time to the
millisecond at the top left of *Watch*, redrawn every frame, on the clock the tune records keep
(`timing.selectedWallMs`, `timing.firstReportWallMs`). Under it is the number of the channel chosen
last, which the tune record keeps too (`timing.selectionNo`). Each press of CH+ or CH−, each step of a
quick run and each pick gets the next number.

1. Turn the clock on, enter *Watch*, and film the whole screen at 120 fps or more, with a short
   exposure so that the digits are sharp.
2. Change channel as the case asks (section 7b). Leave at least 3 s between changes, except in the
   quick-run cases.
3. For each change, read three frames:
   - the first that shows the new banner: its clock, and the number under it;
   - the first where the old picture is gone (black, or the waiting dots alone);
   - the first that shows the new channel's picture.

   After a quick run of presses, read the banner of the last.
4. Write them to `tools/probe-lab/results/calibration.csv`, one change per line. The `selection` and
   `black` columns may be left out, or left empty on a line:

   ```
   banner,picture,selection,black
   18:02:11.482,18:02:12.517,14,18:02:11.801
   ```

5. Export the records, and run `npm run summary`. A line with a number is matched to the tune with
   that number selected within 5 s of its banner. A line without one is matched to the only tune
   selected within a second of its banner. Without the number, two changes within a second of each
   other, a quick run's included, are left out. The summary gives, per kind of change, P50 and P95 from
   the selection to the visible picture, and from the first playback report to it. With the `black`
   column, it also gives the time to the old picture going, and how long the screen stood without a
   picture. Report the black time apart from the time to the new picture.

The clock shows when the page drew its frame, a frame or two before that frame is on screen, so the
results are early by that much at most. The clock's own redraws are the only extra work: turn it off
for every other test.

**Start buffer.** The default is 1 s before a channel starts and 3 s before it plays on after a
stall (`setBufferingParam`, for play and for resume), after the measurements in CHANNEL-START.md.
Setup → *AVPlay start buffer* cycles through 1 s, 2 s, 5 s and the TV's default; resuming always
gathers at least 3 s. Samsung doesn't promise that a smaller buffer gives a faster start, and the TV
may not accept every value. Compare each setting's start times and its stalls together
(`bufferingEvents`), never the start time alone.

Phase 1 doesn't require any playback timing. The *Watch* records are there for the phase 2 review.

## 7a. What Samsung's documentation establishes, and what it doesn't

This summarises an external review of Samsung's AVPlay, AVPlayStore and Adaptive Streaming pages,
which this work could not open itself. Only the TVs can confirm playback.

| Point | Status |
|---|---|
| AVPlay plays HLS (`.m3u8`) and MPEG-DASH (`.mpd`) | Documented |
| MPEG-TS container, H.264, HEVC, AAC | Documented, within each model's limits; DTS is not supported on recent models |
| A raw Xtream `.ts` live stream over HTTP (endless, no length, possibly odd timestamps or headers) | **Not established**: tested in phase 2 |
| AVPlay fetches media itself, not through the page's XHR or fetch | Documented. Browser CORS is not what limits playback, but TLS, redirects, headers, authentication and formats still can. M3U and Xtream requests from the app still need the phase 1 CORS tests |
| `setBufferingParam` sets the start and resume buffers | Documented. A shorter start or switch is **not** guaranteed |
| `oncurrentplaytime` marks the first visible frame | **Not established** (see section 7) |
| Recovery after errors | The app's job: AVPlay only reports buffering and errors |
| More than one player at once (`webapis.avplaystore.getPlayer()`), for prebuffering | Documented, up to four instances, subject to memory. **Used since 2026-12-14** (the owner's decision, after measured switching was too slow): see the rule below |
| Each API above on each target Tizen version | To check per model: the inventory records the AVPlay version |

**The rule for a second connection (changed 2026-12-14).** It used to be that the app never opens a
provider connection the viewer didn't ask for. The owner changed it so that zapping can be fast. Now
the app may load one channel in advance, on AVPlay's second player, only:

- **While zapping.** It loads after CH+ or CH−, from the new channel's first playback report, and only
  the next channel in the same direction: one per change, never on focus in the list.
- **After a channel picked from the list, only if Setup asks (added 2026-12-15).** The setting's third
  value, *while zapping, and after a channel picked from the list*, also loads the neighbour of a
  channel chosen another way: from the list, on entering *Watch*, on coming back to the app, or with OK
  on a failed channel. It is the next one in the last zap's direction, CH+ until there was one. Off by
  default.
- **For 15 s at most.** It is let go after that, or as soon as another channel is chosen.
- **With `PREBUFFER_MODE`.** It loads without taking the decoder. A TV that refuses it keeps one
  player.
- **Where the provider allows two connections.** That means an M3U link, or an Xtream account whose
  last sign-in allowed two screens or more, with two free. An account not yet seen gets none.
- **With 120 MB of memory free,** where the TV says.
- **While the playing channel holds (added 2026-12-15).** A stall of the playing channel that begins
  within 10 s of the preload's start lets the preload go at once. After two such stalls, or one freeze
  of the picture as a preload starts, nothing more is loaded in advance until the app starts again or
  the setting is changed. Setup says so, and the log records each one. Since 2026-12-23 a channel lost
  within 45 s of the preload's start counts as such a stall, and is tried again without a preload.
- **When Setup allows it.** Setup → *Next channel in advance* turns it off: one connection at a time.

A tune that used it records `timing.preload` (how long it was held, and whether it was ready); a tune
that started one records `timing.nextLoadStartedMs`. Compare switch times with the setting on and off
on the same channels, and watch the playing channel's stalls while a preload loads: each `watched`
record counts them (`stallsWhileLoadingNext`), and the summary adds them up per start buffer.

## 7b. Switch-time validation (added 2026-12-15)

The target is a range, not a figure: about 0.5 to 1 s to the visible picture for a channel loaded in
advance, and 1.5 to 3 s or more for one from nothing, depending on the server. The aim for a channel
that was ready when pressed for is 500 ms (added 2026-12-16, CHANNEL-START.md step 4). Report each as P50
and P95 of **selection to visible picture** (the calibration above), with P50 and P95 of `prepareAsync`,
`play()` and the first playback report beside it, separately for ready, still loading and from nothing.
Report also the share of CH+ and CH− presses that found the channel ready, and why the rest did not
(the summary's *next channel at each press* table). `npm run summary` prints them.

Keep a faster setting only where it shortens the time to the visible picture without more stalls or
freezes.

Report also *Thread late*, P50 and P95, for each kind of change: the longest a 50 ms timer ran late
from the handover to the first report (`timing.mainThreadLateMs`, CHANNEL-START.md step 5). Report it
before changing the buffers, the retries or the players. Above about 50 ms, find what ran then first.
It is a rough sign: a low value does not show that JavaScript no longer delays the picture, so read
it beside the filmed times, never alone.

Run 20 to 30 changes for each line below, on the Tizen 6.0 TV and a newer one, and on a 2018 to 2020
TV when one is available:

| Case | How |
|---|---|
| CH+/CH−, loaded in advance and ready | Zap, waiting 3 to 8 s on each channel |
| CH+/CH−, still loading | Zap again 1 to 2 s after each picture comes |
| Quick runs | Two quick presses, three or more, and a key held down: the summary counts which found the channel ready |
| Launch | Close the app and open it again with a saved list, then once after a new playlist (downloaded); once with the first channel off the air, so that the launch needs its tries |
| CH+/CH−, from nothing | The setting off, or the first change after entering *Watch* |
| Picked from the list | OK in the list, with the setting on each of its three values |
| Stream kinds | M3U HLS, MPEG-TS, Xtream (`.ts` and `.m3u8`), HTTP and HTTPS |
| Networks | Strong Wi-Fi, weak Wi-Fi (far from the router), Ethernet |
| Servers | A CDN (CloudFront, Samsung TV Plus) and a distant origin (the Maroc channels) |
| Start buffer | 1 s and 2 s, on the same channels |

**Stability, for each start buffer and network:** ten minutes on each of five channels, zapping now
and then. Report stalls per hour, the share of time spent rebuffering, and the stalls that began
while the next channel loaded. A start buffer under 1 s is not offered, and should not be, until
this shows 1 s holding on weak Wi-Fi and the distant servers.

**Older TVs:** check in the log that the TV kept two players (`AVPlay: two players`) and that no
preload stopped for a freeze. A TV that froze is reported with its model and firmware.

**Asking the provider why a channel did not start (added 2026-12-14).** The owner asked for Android
MotionTV's error messages. They need the HTTP status, and AVPlay does not give it: it reports a 403,
a 404, a 503, an absent server and an unknown name alike as `PLAYER_ERROR_CONNECTION_FAILED`. So
after a channel fails to start, the app makes one plain request to the channel's address, only:

- **Once the player has closed its own connection.** The provider never sees two from this TV.
- **For at most 4 s, reading at most 512 bytes.** Then the request is aborted: a live stream is let go
  at its first packet.
- **Never** after a channel that played (its next try is asked instead), with no network, for a
  protected stream, or for an address AVPlay calls malformed.

Each one records `provider-answer`: the kind of answer (none, status, empty, page, stream), the
status and the status line's words. It records neither the address nor what the provider sent.
After a refusal, an Xtream account is signed in to again, at most once every 30 min, to say why
(Android MotionTV does the same by reloading its playlist).

## 7c. Picture but no sound (added 2026-12-15)

Some channels (Chada TV was the first reported) sometimes play with no sound. The app now watches the
audio of every channel so that the cause shows in the records:

- **At the start:** every track the stream has (`getTotalTrackInfo`), and the audio playing. A stream
  with more than one audio track is noted in the log; one with none, warned.
- **While it plays:** the audio playing is read again 5 s into play, every 30 s after, and after
  AVPlay's events (at most once a second, so that a burst makes one or two reads), but not during a
  stall. A change is logged ("Audio changed on … after N s"). An empty list from AVPlay says nothing:
  it is not taken for "no audio", and the first list it does give is the baseline.
- **In each `watched` record:** the audio at the start and at the end, every audio track, each change,
  and AVPlay's events (the first 30, with their count).
- **The yellow key in *Watch*:** a sound check. Press it when you hear nothing. It reads the audio
  and the tracks at that moment into a `sound-check` record, and the banner says what it found.

When it happens:

1. Press yellow, and note whether the sound was missing from the start or went partway through.
2. Change channel and come back. Does the sound return?
3. If you can, play the same channel on another player (Android MotionTV, VLC) at the same moment.
4. Export, and run `npm run summary`: its *Sound* table lists each sound check and each channel's audio.

How to read it:

| What the records show | Likely cause | Fixable in the app |
|---|---|---|
| More than one audio track, and the silent sessions play another one than the good ones | AVPlay picks a silent track | Yes: choose the track that has sound |
| No audio, or an audio format the good sessions don't have | A format the TV cannot play, sometimes served | Sometimes: another track or variant, where there is one |
| The audio changes partway, after an AVPlay event | A switch between HLS variants with different audio | Possibly: a fixed variant, at a cost to adaptive quality |
| The same audio as the good sessions, and silent on the other player too | The source itself | No |

Not established: whether AVPlay reports a variant switch as an event, and whether its stream
information follows such a switch. The first silent sessions recorded will say.

## 8. Gate G1 decision

Fill in one row per test ID and per TV, using the provider cases. The lab cases explain them.

| Test | TV A | TV B | Notes |
|---|---|---|---|
| NET-01 HTTPS M3U | | | |
| NET-02 HTTP M3U | | | |
| NET-03 Xtream sign-in | | | |
| NET-04 Xtream channel list | | | |
| NET-05 provider without CORS (grade) | | | |
| NET-06 redirects | | | |
| NET-07 bad accounts named correctly | | | |
| NET-08 failures bounded, screen responsive | | | |
| NET-09 bad certificates refused | | | |

Verdict:

- **GO:** both TVs pass, directly, with no relay.
- **CONDITIONAL GO:** they pass only through a device-local alternative; record which one, and its
  limits.
- **NO-GO:** a relay would be needed. Stop and decide before going further.

Then stop. Phase 2 (AV-01…15) starts only after this review.
