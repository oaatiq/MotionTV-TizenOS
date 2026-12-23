# 3. Differences, platform limitations and implementation roadmap

## 3.1 Differences, by what they break

Each line names the matrix rows (doc 02) it covers. P0 changes a journey (steps, screens, keys);
P1 changes what the viewer sees on a screen that exists; P2 is visual refinement.

| # | Difference | Rows | Priority |
|---|---|---|---|
| GAP-01 | The app opens on the "MotionTV Probe" developer menu instead of Live TV / quick setup / Settings: every journey has an extra screen and an extra OK | UX-01, NAV-29, 2.1 | P0 |
| GAP-02 | No quick setup (CHOOSE, SIGN_IN, LINK, Loading, All set, Not added); provider details are rows of a developer Setup list, saved as typed, and loaded only when Watch opens | UX-03..10, IPTV-05 | P0 |
| GAP-03 | No Android Settings: no PIN gate, menu, Playlists, Channels & favorites, Preferences, viewer Diagnostics, Back to TV / Exit rows; Back from Setup goes back to the probe | UX-40..46, NAV-24..26 | P0 |
| GAP-04 | One source instead of saved playlists; no Use this playlist, refresh, rename, delete, edit, account check, viewer switching | IPTV-01, IPTV-06, IPTV-07, IPTV-17, IPTV-18 | P0 |
| GAP-05 | Channel numbers are positions (`i + 1` of the playlist, and the row shows the position inside its category); identity is name + group, so favorites and the last channel would follow the wrong channel after a playlist change | UX-25, IPTV-09, IPTV-10 | P0 (defect) |
| GAP-06 | No favorites: no Favorites / All channels categories, no hold-OK toggle, no ★, no "Show only favorite channels" | UX-23, UX-30, FOCUS-10, SET-02, SET-03 | P0 |
| GAP-07 | CH± in the list pages the focus instead of zapping and closing the list | NAV-17 | P0 |
| GAP-08 | No number entry, no PRE-CH, no Guide, no media next / previous (keys not registered) | NAV-08, NAV-18, NAV-19, NAV-21, UX-17 | P0 |
| GAP-09 | Focus return and pacing in the list: no per-list last-focused channel, no 140 ms category preview, held ◀ runs into the rail | FOCUS-03, FOCUS-04, FOCUS-06 | P0 |
| GAP-10 | No More panel, no search field; Back has no "close More" / "clear search" steps | UX-37..39, FOCUS-11, FOCUS-12, NAV-15, NAV-16 | P0 |
| GAP-11 | Back on the picture with no channels goes to the probe menu (Android: nothing); OK with no channels and hold-OK open the probe Setup | NAV-10, NAV-12, NAV-13 | P0 |
| GAP-12 | No starting screen, no 20 s first-load wait, no retry schedule; failure words are the probe's | UX-02, IPTV-13, IPTV-08, UX-11 | P0 |
| GAP-13 | No TV guide: no Now/Next in the banner, no programme lines in the list, no More guide | IPTV-14, UX-27, UX-38, UX-39, SET-06 | P1 (D-02 approved: (a) + (b)) |
| GAP-14 | Banner: full-width, no logo, badge, clock card, guide; shows the probe's codec and timing line | UX-12, UX-13, UX-52 | P1 |
| GAP-15 | Rows: no logos, badges, tidy names, ★, More chip, marquee; playing row has no background; focus has no white outline | UX-26..34 | P1 |
| GAP-16 | Hint strip and empty texts differ from Android's exact words | UX-35, UX-36 | P1 |
| GAP-17 | No hold-for-Settings ring, no transient messages | UX-18, UX-19 | P1 |
| GAP-18 | Busy dots show at once on a tune (Android waits 1.5 s) | PLAY-04 | P1 |
| GAP-19 | Start channel and last channel are one per app, not per playlist; no "When MotionTV opens" | PLAY-01, PLAY-02, SET-12 | P1 |
| GAP-20 | No text size, tidy capitals, maximum quality, refresh interval (fixed 1 h vs 12 h), PIN | SET-04, SET-05, SET-07, SET-09, SET-13, UX-48 | P1 |
| GAP-21 | Developer settings (lab, reference stream, buffer, preload, calibration clock) sit beside the viewer's | SET-16, UX-52 | P1 |
| GAP-22 | Geometry and type are close but not equal (list title 57 vs 60 px, rows 90 vs ≈ 100 px, panel alpha 0.90 vs 0.95, typeface) | UX-20, UX-21, UX-24, UX-26, UX-49, UX-50 | P2 |

The table above is the phase A baseline. The next table says where each gap stands after phase B.

### 3.1.1 After phase B

"Closed in code" means the viewer build does what Android does, by code review, unit tests and the
desktop journeys. No gap is closed on a TV yet (phase F).

| # | After phase B | What is left |
|---|---|---|
| GAP-01 | closed in code: the viewer build opens on the start-up screen, then TV or Settings; the probe is the developer build's (D-07) | quick setup instead of Settings with no playlist (GAP-02) |
| GAP-02 | narrowed: the channels load on the start-up screen and on leaving Settings, no longer on *Watch* | quick setup (phase D); Android's add flow (phase C) |
| GAP-03 | narrowed: "MotionTV Settings" menu and panel, Playlists (interim form), Updates, Back to TV, Exit MotionTV; Back as Android | PIN gate, Channels & favorites, Preferences, viewer Diagnostics (phase D) |
| GAP-04 | open | phase C |
| GAP-05 | narrowed: a row shows the channel's own number, not its place in the category | numbers and identity as Android (phase C) |
| GAP-06 | open | phases C–D |
| GAP-07 | closed in code | — |
| GAP-08 | closed in code: keys registered where the TV offers them | which keys each test TV offers (LIM-05) |
| GAP-09 | closed in code | — |
| GAP-10 | open | phase D |
| GAP-11 | closed in code: Back with no channels does nothing, OK opens Settings | certification check (LIM-13) |
| GAP-12 | narrowed: start-up screen, 20 s first-load wait, retry from 15 s doubling to 15 min | Android's problem words (IPTV-08, phase C) |
| GAP-13 | open | phase C, per D-02 |
| GAP-14 | narrowed: the probe's codec and timing line is in the developer build only | content-width card, logo, badge, clock, Now/Next (phase D) |
| GAP-15 | narrowed: focused rows have the 6 px (3 dp) white outline | logos, badges, ★, More chip, marquee, playing background (phase D) |
| GAP-16 | narrowed: the no-channels hint has Android's words | hint strip and empty-category texts (phase D) |
| GAP-17 | closed in code | — |
| GAP-18 | closed in code: dots after 1.5 s per channel | timing on the TV |
| GAP-19 | open | phase C |
| GAP-20 | open | phase D |
| GAP-21 | closed in code: the probe's settings are in the developer build's Setup only | — |
| GAP-22 | open | phase E |

### 3.1.2 After phase C

Phase C (IPTV sources) changed these gaps; the rest stand as after phase B. Checked by unit tests and
the desktop journeys only.

| # | After phase C | What is left |
|---|---|---|
| GAP-02 | narrowed: Android's add flow in Settings › Playlists (Checking, Added, Already saved, Not added; TV starting in 5 s) | quick setup (phase D) |
| GAP-04 | closed in code, save for the live account check: saved playlists, Use this playlist, Refresh now, Rename, Change link or sign-in, Programme guide, Delete | the account check on opening a playlist; "Let viewers switch playlists" (phase D) |
| GAP-05 | closed in code: numbers and identities as ChannelRepository (tvg-chno, kept across refreshes, SHA-1 identities, moved servers) | — |
| GAP-06 | narrowed: Favorites and All channels categories, OK held toggles a favorite, ★ in the row, favorites per playlist | "Show only favorite channels" in Channels & favorites (phase D) |
| GAP-12 | closed in code: Android's problem words (describeProblem) in the add status and on the playlist page | — |
| GAP-13 | narrowed: the guide is read on the TV per D-02 and kept current; Settings says how it stands | Now/Next in the banner, programme lines in the list, More (phase D); the measurement on the TV (phase F) |
| GAP-19 | narrowed: the last channel is kept per playlist | "When MotionTV opens" (phase D) |

### 3.1.3 After phase D

Phase D (Live TV UI and Settings screens) changed these gaps; the rest stand as after phase C. Checked
by unit tests and the desktop journeys only.

| # | After phase D | What is left |
|---|---|---|
| GAP-02 | closed in code, save for START: the quick setup (CHOOSE, SIGN_IN, LINK, Loading, All set, Not added) on a first start with no playlist and no PIN | START and "Use my phone instead" (LIM-01, the D-01 spikes) |
| GAP-03 | closed in code: PIN gate, the menu in Android's order, Channels & favorites, Preferences, viewer Diagnostics, Back to TV / Exit rows | Diagnostics' figures beyond the last tune's (phase D notes below) |
| GAP-04 | closed in code: the Playlists chooser on the rail and "Let viewers switch playlists" (UX-47, IPTV-18, NAV-30, tizen-D18) | the live account check |
| GAP-06 | closed in code: "Show only favorite channels" puts the list, CH± and the numbers within the favorites | — |
| GAP-10 | closed in code: More, Find a channel, ▲ from the first category to the search, Back closes More and clears a search first | "Looking for “…”…" (the search runs at once) |
| GAP-13 | closed in code: Now/Next in the banner, programme lines in the list, More and its gap cards; the account's short guide for its channels the guide lacks, in the banner and More (D-02 b, `src/app/shortGuide.ts`, tizen-D20) | the measurement on the TV (phase F) |
| GAP-14 | closed in code: Android's card with logo, badge, Now/Next; the clock card; 7 s with a guide | — |
| GAP-15 | closed in code: logos, badges, tidy names, ★, More chip, ▶, the playing row's background, and the cut names that slide on the focused row (UX-33, `src/app/slide.ts`, tizen-D19) | the check on a TV |
| GAP-16 | narrowed: Android's hint strip words for each place the focus can be; three of the four empty texts | "Looking for “…”…" |
| GAP-19 | closed in code: Preferences › Opens on (Last channel or A chosen channel), the start channel taken in the lineup as `StartChannel.kt` | which returns count as opening (LIM-17) |
| GAP-20 | closed in code save Maximum quality: text size 100 / 125 / 150 %, tidy capitals, refresh every 6 / 12 / 24 h, PIN, player name | Maximum quality (LIM-07) |
| GAP-22 | narrowed: sizes are Android's dp × 2 from its code (list title 60 px, rows 100 px, panel alpha 0.95) | typeface (D-03) and the comparison with captures (phase E, D-08) |

### 3.1.4 After phase E

Phase E (visual refinement) measured the list, More, the banner, the overlays and Playlists, then
Settings, its pages, the PIN gate, the quick setup and the start-up screen, against renders of
Android's own composables (doc 04 §4.1, "Phase E: measured against Android" and "Settings and the
quick setup"); the rest stand as after phase D. Checked on the desktop only (Chromium, mock AVPlay).

| # | After phase E | What is left |
|---|---|---|
| GAP-22 | narrowed: Roboto and Android's symbol font bundled (D-03), the focused state layer, the hint strip's line, Compose's font scale tables at 125 and 150 %; borders that take no room, Compose's line-height trim, the quick setup header's space; thirty screens within 4 px of Android but for the hint strip's width (0.5–0.8 %), the sliding line, and the differences D-04, D-05, D-06 and LIM-01 make | the reconnecting screens (no Tizen capture yet); everything on a TV (phase F) |
| GAP-15 | closed in code, and now the focused line's slide is measured again when its place changes, as Android's (More open: the programme fits and rests) | the check on a TV |

## 3.2 Platform limitation register

"Certainty" says how sure the limitation is: **documented** (platform documentation or this repo's
TV measurements), **believed** (known behaviour not yet checked on the test TV), **unknown**. None of
the alternatives below is adopted: each needs approval (decisions in §3.3).

| ID | Android behaviour | Tizen constraint | Certainty | Alternatives | Recommendation |
|---|---|---|---|---|---|
| LIM-01 | Phone setup: the TV runs a web server on the home network; the phone scans a QR code (or types host:port and a code) and sends the login or link (`setup/PhoneSetupServer.kt`); it is the quick setup's first page | A Tizen web application has no API to listen on a TCP port | believed for web apps; hybrid options unknown | (a) a hybrid package with a native or .NET service application that serves HTTP, if Samsung allows it for this app's privilege level; (b) Samsung's multiscreen (Smart View / MSF) channel between a phone web page and the TV app, if still supported on the target years and reachable from a phone browser; (c) a rendezvous relay where the phone page encrypts for a key the TV shows in the QR code, so the relay never sees the credentials (optional, never needed to watch); (d) no phone setup: the quick setup starts on CHOOSE | Spike (a) and (b) on the test TV before choosing. Do not ship a START page that cannot work; do not drop it silently either (spec §3) |
| LIM-02 | — | Screenshots: an app cannot capture the AVPlay video plane, and a desktop browser has none; the Android Play captures are from an older build | documented (this repo: video plane under `#root`) | web layer from the TV's Web Inspector and from Playwright at 1920 × 1080; photos for transitions with video | Compare geometry on the web layer; recapture Android references from the baseline commit (doc 04, R-list). Phase E: drawn from the source on the JVM (no Android emulator on the build machine), thirty screens measured; an Android TV capture can confirm them |
| LIM-03 | Text entry with the Android TV system keyboard | Samsung's system keyboard (IME) looks and behaves differently (Done 65376, Cancel 65385) | documented | none that keeps a system keyboard; a drawn keyboard would be a new pattern (forbidden, spec §17.3) | Accept the system keyboard as a platform difference; keep the field flow (OK opens, Done closes, focus stays) |
| LIM-04 | Roboto (Android's default sans-serif) | Tizen's fonts differ (SamsungOne here); glyph widths change line breaks and fit | documented | bundle Roboto in the package; or keep SamsungOne and tune sizes by measurement | Done (D-03): Roboto 3.015 (OFL) in 400, 500, 600 and 700, and the nine symbols Android draws from Noto Sans Symbols, subset from Android's font; +231 KB in the package (282 to 513 KB zipped). Measured on the desktop against the JVM renders: texts within 4 px, the hint strip 0.5–0.8 % narrower (Roboto 2.138 there). Still to measure: the first paint on a 2017–2019 TV (phase F) |
| LIM-05 | Digits, PRE-CH, Guide, Menu/Settings and media keys as in §1.2 | Keys must be registered (`tvinputdevice`); remotes differ by model year (the Smart Remote has no digit keys); Menu belongs to the TV | believed; per-model support to read from `getSupportedKeys()` | register every Android key the TV offers; Settings stays reachable by hold OK and the rail as on Android | Register all; record which the test TVs offer; accept Menu as unavailable where the TV keeps it |
| LIM-06 | TV guide: XMLTV from the playlist, the Xtream account or a set link, read on the device with a memory guard | Chromium 47–76 on 2017–2021 TVs has no streaming decompression; an XHR holds the whole file; guides run 10–200 MB; this repo's PRODUCTION-READINESS says never parse a full XMLTV on the TV and suggests a server, which spec §17.11 forbids as a requirement | documented (PRODUCTION-READINESS §4.3) | (a) on the TV, bounded: ranged downloads fed to a streaming inflater (for example pako, MIT) and an incremental reader that keeps only the lineup's channels and a window of hours; (b) the Xtream account's short EPG for the banner and More (per channel, on demand); (c) an optional helper service, never required | (a) for any guide link, (b) as a complement for Xtream; behind a memory and time gate measured on the lowest-memory test TV |
| LIM-07 | Maximum quality (Auto / 720p / 1080p) | AVPlay offers bitrate limits for adaptive streams (`setStreamingProperty`); a fixed-rate TS stream cannot be capped by either platform | believed | AVPlay bitrate cap from the chosen height | Implement and verify on TV; same scope as Android (adaptive streams) |
| LIM-08 | Even volume (on by default): a loudness leveller in the player | AVPlay is a hardware pipeline; the app gets no audio samples | believed | none on the TV | Leave the row out and say so in this register (needs approval: the Preferences list then differs) |
| LIM-09 | Match refresh rate (off by default in MotionTV) | the app cannot set the panel's refresh rate; the TV's own picture settings do | believed | none | Leave the row out (approval) |
| LIM-10 | "Source is a local file" | Reading USB storage needs the filesystem privilege and a different path model | believed | `tizen.filesystem` with the read privilege | Decide in phase C; rarely used on a TV |
| LIM-11 | Movies and Series (rail, All set chips and buttons) for Xtream accounts | outside this programme's scope (spec scope line) | — | implement later; or show nothing | Done: see [05-LIBRARY-AND-GUIDE.md](05-LIBRARY-AND-GUIDE.md). Before: show nothing for now |
| LIM-12 | Updates: "Google Play" | Samsung's app store updates the app | — | the same row with Samsung's wording | Reword the value only (approval) |
| LIM-13 | Back with no channels does nothing; Back in the list leaves without a question | Samsung's app certification has rules for Back at the first level | unknown (check the current certification checklist) | keep Android; or leave on Back at the no-channels screen | Keep Android unless certification requires otherwise |
| LIM-14 | TV standby closes Settings when channels exist | Tizen may suspend or end the app on standby; telling standby from Home needs a platform signal | unknown | power or visibility signals, to be measured | Measure on the test TV, then propose |
| LIM-15 | Paused by the system (another app's sound): "Paused", OK resumes | Tizen hides or ends the app instead | believed | nothing to do if no such pause exists | Verify; drop the row if Tizen never pauses AVPlay for another app |
| LIM-16 | Start with the TV (on by default) | A Tizen web app cannot start itself when the TV turns on: an on-boot service needs a privilege Samsung grants to partners only. The TV's own Autorun Last App (Settings › General › Smart Features, with Autorun Smart Hub) reopens the app that was on screen when the TV went off, but on many 2019–2020 TVs only store and built-in apps, not apps installed from a computer (Developer Mode), as MotionTV is for now: reported for other Tizen web apps (Free My TV, CleanFrame) and on Samsung's developer forum; Samsung says it "may not be supported depending on the app". It also misses after Home or Exit, after the mains were cut, and with no internet at power-on some TVs open Samsung TV Plus; older models reopen the last source instead | observed on a tester's TV (Dec 2026, a 2019–2020 menu in French): both settings on, MotionTV not reopened; model and power-off state not yet recorded | (a) guidance (in code): the TV's setting, MotionTV on screen at power-off, and the home screen's first place where the TV does not reopen it; (b) a Samsung store release, where the TV reopens store apps (D-06); (c) MotionTV reopening itself from the background on a power or visibility signal: needs background support, changes D-04 and AVPlay's start, not proposed; (d) a partner-signed on-boot service: not available | Keep (a). On the tester's TV, with the developer build: turn the TV off by its power key with MotionTV on screen, then on; the records say "Started" if the TV relaunched it, "App visible again" if it resumed it, neither if it ignored it. Record the model (Settings › Support › About This TV) |
| LIM-17 | "Opens on" a chosen channel: shown each time MotionTV opens, "from the TV's home screen or when the TV turns on or wakes" | Tizen tells a return to the app only by the page becoming visible again, which may also follow the TV's own menus or overlays | believed | (a) every return counts as opening (in code now, as Android's words say); (b) only a relaunch counts, so a return from an overlay keeps the channel that was on | Measure on the test TV which returns make the page visible again, then choose (approval) |
| LIM-18 | Times (clocks, the guide, the history) at the exact time in the device's zone, whose clock and zone rules Android keeps up to date with the system | A web app's `Date` uses the web engine's zone, which a TV can have apart from its clock settings; a TV's clock can be set by hand, or start at 1970 for half a minute; and a TV's zone data can be older than a country's rules: Morocco went back to GMT for good on 20 September 2026, and a TV with older data keeps GMT+1, an hour ahead (seen by a tester in Casablanca, Dec 2026) | observed on a tester's TV (Dec 2026) | (a) checked on the internet (in code now, `src/app/netTime.ts`): the moment and the zone's offset by its current rules from the World Time API (worldtimeapi.org, else time.now), asked by the TV's zone when it names a place (a VPN cannot change it), by the TV's address otherwise; the moment alone from Cloudflare's trace when neither answers. The moment is carried on by the monotonic clock and checked at start, every 6 h, after a failure (1, 5, 15, then every 30 min), when the internet or the app comes back, and when the two clocks stop agreeing (standby, a clock set). Where the TV's zone data agrees with the service it is kept (it knows the zone's coming changes); where it differs, the service's offset holds while the service says (or 12 h before and 48 h after). Until the check answers, and with no service, the TV's zone from `tizen.time`, with rules newer than its data (`NEWER_RULES` in `src/platform/timeFormat.ts`: Morocco); (b) the web engine's `Date` alone, as before | Keep (a). Confirm on the test TVs that the services answer from a packaged app (the formats are the published ones; this repo's build machine cannot reach them) and that the records say "Time checked". The records keep the services' names, statuses and figures (`tvZoneDataSaysMin`, `offsetMin`, `overruled`, `tvClockOffByS`, `roundTripMs`), never their answers, which hold the TV's internet address |

Phase D notes, none checked on a TV yet:

- LIM-01 (D-01): the quick setup starts on CHOOSE. There is no START page and no "Use my phone
  instead"; Back on CHOOSE leaves MotionTV, as Back on Android's first page does.
- LIM-11 (D-05): the quick setup's cards, the link hint and All set speak of live TV only. All set
  has no Films and Series tiles or buttons.
- LIM-07..09, LIM-16 (D-04): Preferences leaves out Even volume, Maximum quality and Match refresh
  rate. Start with the TV is a line of guidance, pointing to the TV's own Autorun Last App setting,
  saying that many TVs reopen only store apps that way and offering the home screen's first place
  instead (tizen-D09-start-with-tv).
- LIM-17: every return to the app counts as opening, for Opens on.
- Diagnostics shows the last tune's figures (resolution, frame rate, codecs, bitrate, start times),
  because Settings stops the stream. It leaves out the sound decoder and output, bandwidth, buffered
  time, dropped frames, buffering events, recoveries, "typically" times and volume levelling.
- Names: country names in badges come from a table generated from the JDK for a fixed set of
  languages (`tools/placenames`), where Android reads the device's own locale data.
- Search runs at once, on the page's one thread, so "Looking for “…”…" never shows. A remote has no
  letter keys, so a letter never starts a search.
- Done after D5: the account's short guide for the banner and More (D-02 b, `src/app/shortGuide.ts`):
  for an Xtream channel the TV guide has nothing on now for, get_short_epg for that one channel, asked
  once the banner or More has rested on it for 0.5 s (CH+ held or ▲ ▼ in More ask only for the channel
  stopped on), one request at a time, kept 30 min or until its programmes end, 5 min before a failed
  one is asked again, never for the list's rows; the address holds the account's password, so no
  record keeps it. Android has no such fallback: where its guide lacks a channel, More says so. The
  Playlists chooser and "Let viewers switch playlists" (UX-47, IPTV-18, NAV-30): what each playlist
  brings says "Live TV" for every one, a login included (D-05); and the focused row's cut lines that
  slide (UX-33): Android's timings and sizes, one CSS animation for its three slides so that the
  page being drawn again does not restart it, the edges' fades painted in the row's colour (the same
  look on its plain background). Still to see on a TV: that Chromium 47–76 runs the animation
  smoothly beside the picture.

Phase C notes, none checked on a TV yet:

- LIM-01: Settings › Playlists has no phone tile; adding needs the remote and the TV keyboard. The
  D-01 spikes still need the test TV.
- LIM-06 (D-02 a and b): the guide is downloaded through fetch's stream (the probe measured no CORS
  barrier for fetch), unpacked as it arrives by a hand-written inflater (no DecompressionStream before
  Chromium 80) and read in 15 ms slices. Only the playlist's channels from 3 h ago to 36 h ahead are
  kept (250 000 programmes at most, as Android). Where the TV has no fetch stream, the whole answer is
  read, 64 MB at most. On desktop, a 347 MB guide (14.6 MB gzipped, 8 000 channels over a week) took
  6.0 s and kept 80 000 programmes in 7 MB; the TV's figures and the gate's limits are phase F's
  measurement. The account's short EPG (get_short_epg) is read by `readShortEpg`; the banner and More
  use it since phase D (`src/app/shortGuide.ts`). No guide is saved on the TV yet: after a restart, Now/Next waits for the first download.
- LIM-10: no "Source is a local file"; the link field's label leaves out "or file path".
- LIM-11 (D-05): the login tile says "Live TV" and has no Films/Series chips; the BothHint is left out.

Phase B notes, none checked on a TV yet:

- LIM-01: the viewer build has no START page and no phone tile. The D-01 spikes still need the test
  TV.
- LIM-05: every Android key is registered when `getSupportedKeys()` lists it (digits, PRE-CH, Guide,
  Menu, ⏭ ⏮). Whether Samsung TVs give the Menu key to apps is unknown. Settings stays reachable by
  holding OK and from the rail, as on Android.
- LIM-13: Android's behaviour is kept: Back with no channels does nothing, and Back in the list
  leaves. The certification checklist is still to be read.
- LIM-14: the app stops the stream when hidden and tunes again when shown. Standby is not told
  apart from Home yet.

## 3.3 Decisions

All eight were approved as recommended before phase B started.

| ID | Question | Options | Approved (as recommended) |
|---|---|---|---|
| D-01 | Phone setup (LIM-01) | spike (a)/(b) first · adopt (c) relay · adopt (d) no phone setup | Spike (a) and (b) on the TV in phase B; decide after |
| D-02 | TV guide (LIM-06) | (a) on-TV bounded reader · (b) Xtream short EPG · (c) optional helper | (a) + (b), measured |
| D-03 | Typeface (LIM-04) | bundle Roboto · keep SamsungOne | Bundle Roboto, measured. Done in phase E (LIM-04) |
| D-04 | Preferences that cannot work (LIM-08, LIM-09, LIM-16) | leave out · show with an explanation | Leave out Even volume and Match refresh rate; Start with the TV becomes guidance |
| D-05 | Movies / Series (LIM-11) | out of scope now · implement | Out of scope at first; since implemented ([05](05-LIBRARY-AND-GUIDE.md)) |
| D-06 | Updates wording (LIM-12) | Samsung wording · leave out the row | Samsung wording |
| D-07 | Where the probe's developer screens go (GAP-01, GAP-21) | hidden entry in the shipped app (e.g. a long press of a colour key on Diagnostics) · a separate developer build | A separate developer build from the same source, so the shipped app has Android's hierarchy only |
| D-08 | Android reference captures (LIM-02) | recapture from `69d97c83` on the Play AVD (you, or a machine with an Android emulator) · accept the Play captures as approximate | Recapture; the Play captures disagree with the source (doc 04). Phase E: drawn from `69d97c83`'s composables on the JVM instead of the AVD, which the build machine cannot run (`tools/android-references`): the Live TV screens, Settings and the quick setup, in the play build |

## 3.4 Implementation roadmap

Ordered by dependency; each phase ends with evidence, not with a claim. Rows refer to doc 02.

### Phase B — navigation foundation (P0 journeys)

1. **App shell with Android's modes.** STARTING → WELCOME / ADMIN / EASY as `AppViewModel.start`;
   the probe menu leaves the shipped path (D-07). Rows UX-01, UX-02, NAV-29, 2.1.
2. **Remote map as §1.2.** Register digits, PreviousChannel, Guide, MediaTrackNext/Previous where
   offered; CH± zap and close every overlay; Back rules per screen; never take volume, Home or Exit.
   Rows NAV-08, NAV-13..21, GAP-07, GAP-08, GAP-11.
3. **Focus model of the list**: `ListPlace` (last focused per list), 140 ms preview, ◀ fresh-press
   guard into the rail, focus return to the shown category, arrow repeats gated to frames.
   Rows FOCUS-02..08, NAV-05.
4. **Overlays**: number entry (4 digits, 2.5 s), hold-for-Settings ring (400 ms / 2 s), transient
   messages, busy dots after 1.5 s. Rows UX-17..19, PLAY-04.
5. **Spikes** for D-01 (phone setup) and LIM-05 / LIM-13 / LIM-14 on the test TV.

Evidence: journeys J-06, J-08, J-10, J-11 pass in the desktop journey runner; key support recorded
on the TV.

**Status: items 1–4 done in code; item 5 waits for the test TV.**

- `npm run journeys` passes 38 checks over J-01, J-04..J-08, J-10, J-11, J-14 and the interim J-16
  (doc 04 §4.2.1). `npm test` passes 192 unit tests.
- Item 1 differs from the plan in one place: with no playlist, the app opens Settings on Playlists
  (Android's ADMIN branch) instead of WELCOME. The quick setup is phase D. Until then, Playlists is
  an interim one-provider form.
- Settings shows Playlists and Updates only. Channels & favorites, Preferences and Diagnostics are
  left out until they exist (phase D), so the menu has no rows that lead nowhere.
- Still to record on the TV: which keys it offers (LIM-05), Back at the first level (LIM-13),
  standby (LIM-14), and the D-01 spikes.

### Phase C — IPTV sources

1. **Data model as `SettingsRepository`**: saved playlists, active id, per-playlist favorites, last
   channel, start channel, guide link; one-time migration of the probe's record (credentials kept
   local and redacted as now). Rows SET-01..03, SET-17, IPTV-01.
2. **Lineup as `ChannelRepository`**: stable ids, duplicates dropped, numbers kept across refreshes,
   groups, Favorites / All channels. Port with unit tests against the Android cases. Rows UX-23,
   UX-25, IPTV-09..11.
3. **Add flows** with Android's words: Checking → Added / Already saved / Not added; sign-in form
   problems; `describeProblem`; default names; demo playlist. Rows IPTV-02, IPTV-05..08, IPTV-16.
4. **Loading as Android**: 20 s first wait, retry schedule, refresh interval, cache. Rows IPTV-12,
   IPTV-13.
5. **Guide** per D-02, with its memory gate. Row IPTV-14.

Evidence: J-02, J-03, J-16 in the runner against the probe lab's mock panel; an Xtream and an M3U
account on the TV.

### Phase D — Live TV UI and Settings screens

1. List components: `ChannelRow` (one and two lines, ▶, number, logo, badge, ★, More chip, marquee),
   `CategoryRow`, rail, header, hint strip with Android's words, empty texts, search field.
2. More panel and gap cards; banner with logo, badge, Now/Next; clock card; no-channels hint.
3. Quick setup pages (CHOOSE, SIGN_IN, LINK, Loading, All set) and START per D-01.
4. Settings: PIN gate, menu with detail panel, Playlists and its sections, Channels & favorites,
   Preferences (per D-04), viewer Diagnostics, Updates (D-06). Text size 100 / 125 / 150 %.
5. Keep `src/app/playback.ts` and the AVPlay controller as they are: the UI calls the same
   `Playback` interface; preload stays optional, invisible and off the focus path.

Evidence: all journeys in the runner; screenshots of every screen at 1920 × 1080.

**Status: items 1–5 done in code, checked by unit tests and the desktop journeys only.**

- `npm test` passes 311 unit tests. `npm run journeys` passes all 137 of its checks (doc 04
  §4.2.1: every journey but J-13, and the phase D sections), with screenshots tizen-D01..D20 in
  `screenshots/phase-d/`.
- Item 3: START is not built (D-01, LIM-01); the quick setup starts on CHOOSE.
- Items 1–4 are done in code, except START (D-01): the Playlists chooser with "Let viewers switch
  playlists" (UX-47, IPTV-18, NAV-30), the sliding names (UX-33) and the account's short guide
  (D-02 b) since D5.
- Item 5: `src/app/playback.ts` and the AVPlay controller are unchanged.

### Phase E — visual refinement

Recapture the Android references (D-08), apply D-03, measure each component against its Android
capture (positions, sizes, line breaks, colours), fix, and record the result in the screenshot
report. No row density increase and no font reduction to fit more rows (spec §4.2).

**Status: done on the desktop: the Live TV screens, then Settings and the quick setup.**

- The references: FluxTV's composables at `69d97c83` drawn on the JVM (Robolectric, 1920 × 1080 at
  2 px per dp) with the journeys' data, as the AVD would draw them; the machine here cannot run an
  emulator (`tools/android-references`, doc 04 §4.1). R-01 to R-20, the play build.
- The measurement: `tools/parity-measure.py`, every text's ink position, size and colour, fifteen
  pairs (`screenshots/phase-e/`). All within 4 px but the hint strip's width (0.5–0.8 %, the two
  Roboto versions) and the sliding line (compared at rest only).
- Fixed from the measurements: Roboto and the symbol font (D-03), the hint strip's 55 px line,
  the focused state layer, Compose's font scale tables at 125 and 150 % (no row made smaller, no
  text smaller: spec §4.2), rows with no programme line at 150 %, the slide measured again when its
  place changes, and Favorites' count after a favorite made in Settings.
- Settings and the quick setup (fifteen more pairs, the app's own `AdminScreen` and `WelcomeScreen`
  with its view model, reached with the remote's keys): within 4 px but for what D-04, D-05, D-06
  and LIM-01 leave out. Fixed from them: CSS borders that made every bordered control 12 px larger
  (Compose's border takes no room), the quick setup header's split of its space, the line-height
  trim of panel text, the PIN field's width, Diagnostics' figures back at Android's 18 sp and their
  title scrolling with them, the text size preview wrapping, and the gaps the source gives.
- `npm test` passes 318 unit tests; `npm run journeys` 148 checks; the smoke run passes.
- Left: the reconnecting screens (no Tizen capture yet), the slide as a video (R-21); then
  everything on a TV (phase F).
- `src/app/playback.ts` and the AVPlay controller are unchanged.

### Phase F — validation on Samsung TVs

Run J-01..J-16 on the physical TVs (at least the 2021 UA55AU7000 already measured, and one 2017–2019
model), with the remote, recording each step; fill the final parity report (doc 04 §4.3). A row
becomes IDENTICAL only with that evidence.

### What stays as it is

`src/core/*` (ports of Android's parsing, recovery, steps, channel versions, redaction), the AVPlay
controller and preload in `src/app/playback.ts`, the channel cache, and the probe's measurement
tools (moved to the developer build per D-07). The spec's rule that playback optimisation never
changes navigation is kept by leaving the controller's interface unchanged.
