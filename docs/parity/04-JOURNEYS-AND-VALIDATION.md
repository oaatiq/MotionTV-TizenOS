# 4. Journeys, screenshot comparison and validation

## 4.1 Screenshot comparison report

### Method

- **Android references.** The only Android TV captures that exist are the Google Play listing's, in
  the FluxTV repository: `play/graphics/tv-*.{jpg,png}` and `play/trailer/*.png`, 1920 × 1080, from
  an Android TV emulator at density 320 (1 dp = 2 px) or a MiniX box (`play/README.md`). They are
  **not from the baseline commit**: `tv-3-channels.jpg` has a 774 dp list panel where the source
  has 844 dp, and an older hint strip. They show the look; for geometry and words the source wins,
  and they must be recaptured (R-list below, decision D-08).
- **Tizen captures.** `dev/parity-shots.js` renders the current build in Playwright's Chromium at
  1920 × 1080, device scale 1, with `dev/mock-tizen.js` and the same demo playlist
  (`play/demo-playlist.m3u`), and measures the list's boxes from the DOM. There is no video plane
  in a desktop browser (the white area at the right of the list and behind the banner is the mock's
  empty plug-in), and Chromium here is newer than the TVs' (47–76), so these captures prove layout,
  not TV rendering (LIM-02).
- Side-by-side images: `docs/parity/screenshots/CMP-*.jpg` (Android left, Tizen right, half size).

### Android reference inventory

| Ref | File (FluxTV repo) | Screen | Use |
|---|---|---|---|
| A-01 | `play/trailer/first-run.png` | quick setup START | look, words |
| A-02 | `play/trailer/setup-step2.png` | quick setup CHOOSE | look, words |
| A-03 | `play/trailer/login.png` | SIGN_IN with the system keyboard | look |
| A-04 | `play/trailer/login-filled.png` | SIGN_IN filled | look |
| A-05 | `play/trailer/login-no-keyboard.png` | SIGN_IN without keyboard | look |
| A-06 | `play/graphics/tv-1-watching.jpg` | picture, banner without guide, clock card | look |
| A-07 | `play/trailer/signin-result.png` | picture, banner with logo and Now/Next | look |
| A-08 | `play/graphics/tv-3-channels.jpg` | channel list (older build) | look only |
| A-09 | `play/graphics/tv-2-settings.png` | Settings menu (MiniX box) | look, words |

### Comparisons made

| Cmp | Image | Android | Tizen | Findings (measured on the captures) |
|---|---|---|---|---|
| CMP-01 | `CMP-01-first-launch.jpg` | A-01 quick setup START | Probe home menu | Different screen altogether (UX-01, UX-03). |
| CMP-02 | `CMP-02-watching-banner.jpg` | A-06 | Watch, banner | Android: content-width card ≈ 96–780 × 824–1025 px with the clock card at the top right. Tizen: full-width card 96–1823 × 818–1015 px, no clock card, a probe status line ("H264_AAC · playing after 0.4 s"). UX-12, UX-13, UX-52. |
| CMP-03 | `CMP-03-channel-list.jpg` | A-08 (older build) | Watch, list | Panel: Android capture 1548 px (774 dp, older build), source 1688 px; Tizen 1686 px. Focused channel row: Android 100 px high, 748 px wide; Tizen 90 px high, 742 px wide. Selected category: Android 432 × 95 px (older width); source 500 px; Tizen 500 × 90 px. Title: Tizen 57 px (source 30 sp = 60 px). Android has Favorites and All channels; Tizen starts with the groups. Focus outline: neither capture shows the 3 dp white outline on the list row (it is in the source for TV); Tizen has none in CSS. Numbers: Tizen shows 1, 2 in each category. Hint strip words differ. UX-20..26, UX-31, UX-32, UX-35. |
| CMP-04 | `CMP-04-settings.jpg` | A-09 Settings menu | probe Setup | Different screen: Android's menu + detail panel against a flat developer list (UX-40, SET-16). |

The focused list rows in A-08 have no white outline, yet `ChannelRow` in the baseline draws a 3 dp
`FluxFocus` border on a TV (`ui/components/Components.kt`, "A TV's row in focus has the white border
of every focused control (REQ-SEN-015)"): A-08 predates it. The source is followed (UX-32), and the
recapture (R-19) confirms it on screen.

### Recapture list (from commit `69d97c83`, Play AVD: `hw.screen=no-touch`, 1920 × 1080, density 320, D-pad)

| R | Screen | R | Screen |
|---|---|---|---|
| R-01 | Starting ("Preparing television…") | R-11 | transient "“name” added to Favorites" |
| R-02 | quick setup LINK | R-12 | More panel with guide |
| R-03 | quick setup Loading | R-13 | More gap card (no guide) |
| R-04 | All set with countdown | R-14 | PIN gate |
| R-05 | Not added (sign-in and link) | R-15 | Settings › Playlists (first run and with two saved) |
| R-06 | no-channels hint: loading, failed, empty | R-16 | Channels & favorites |
| R-07 | reconnecting screen: healing, not on (way out) | R-17 | Preferences (each value) |
| R-08 | connection notice | R-18 | Diagnostics |
| R-09 | number entry: match and "No channel N" | R-19 | channel list: channels, categories, rail, search, empty texts; one- and two-line rows; at 100 / 125 / 150 % |
| R-10 | hold-for-Settings ring, both texts | | |

## 4.2 End-to-end journey suite

Each journey lists the viewer's keys and what Android does at each step (doc 01). The same keys are
sent to Tizen; a journey passes when every step's screen, focus, words and playback match. "Tizen
today" is a prediction by code review, to be replaced by a run.

Runners: the desktop journey runner (Playwright + `dev/mock-tizen.js` + the probe lab's mock
playlist and Xtream panel) for logic and words; the physical TV with the remote for the final
report. Evidence per run: the key log, a capture per step (web layer), the app's records with
credentials redacted.

| J | Journey | Keys and Android result | Matrix rows | Tizen today |
|---|---|---|---|---|
| J-01 | First launch, no source | Launch → Starting → quick setup START, focus "Use the remote instead" (no key) | UX-01..03, UX-10 | fails at step 1: Probe home |
| J-02 | Configure Xtream | OK → CHOOSE (login card focused) → OK → SIGN_IN (Server address focused); type the three fields; Sign in. Wrong address → "That is not a server address…"; missing user → "Enter the user name and password your provider gave you." | UX-04, UX-05, IPTV-02, FOCUS-13 | fails: no quick setup |
| J-03 | Authenticate and load | after Sign in: "Signing in…" at once → "Loading your channels" → All set (counts, Watch live TV now focused, TV in 5 s) → picture, first channel, banner | UX-07, UX-08, IPTV-03, IPTV-04, FOCUS-15 | fails: loads only on Watch |
| J-04 | Open Live TV | relaunch with a playlist: Starting → picture on the last channel, no key | NAV-29, PLAY-01 | fails: Probe home first |
| J-05 | Browse categories | OK → list on the playing channel's group; ◀ → categories; ▲ ▼ (channels follow after 140 ms); ▶ → channels, focus kept per list; ◀ ◀ → rail (fresh press only); ▶ back | FOCUS-02..07, UX-23, IPTV-11 | partly: no Favorites/All, no preview delay, no per-list focus |
| J-06 | Move focus without retuning | in the list, ▲ ▼ through 20 channels and categories: nothing tunes, the picture keeps playing | FOCUS-01 | expected to pass (smoke test checks this) |
| J-07 | Select and play | OK on a channel → tune, list closes, banner 4.5 s; ◀ banner; ▶ toggles it; Info toggles it | PLAY-03, NAV-06, NAV-07, UX-12 | logic expected to pass; banner look differs |
| J-08 | Open and close the channel list | OK opens; OK on the playing channel closes with banner and no retune; Back on the picture opens | NAV-09, FOCUS-09 | expected to pass |
| J-09 | Open and close More | ▶ on a channel → More for that channel; ▲ ▼ More follows; ◀ closes; ▶ again; Back closes More (list stays) | UX-38, UX-39, FOCUS-11, NAV-15 | fails: no More |
| J-10 | Back through nested states | Settings › Preferences › When MotionTV opens: Back → Preferences (Opens on focused) → Back → menu (Preferences focused) → Back → picture; list: Back leaves the app | NAV-13, NAV-14, NAV-24..26, FOCUS-14 | fails: no Settings hierarchy |
| J-11 | Change channels with shortcuts | CH+ ×1 tunes at once; CH+ ×4 quickly → banners, last tuned after 700 ms; held CH+ → paced; in the list CH− zaps and closes it; digits "1","2" → number entry → OK; PRE-CH → previous channel | NAV-01..04, NAV-17..19 | partly: picture zapping matches; list CH± pages; no digits, no PRE-CH |
| J-12 | Add and remove favorites | in the list hold OK on a channel → ★ and "“name” added to Favorites"; Favorites count +1; in Favorites hold OK → removed, focus to the neighbour; "No favorite channels yet." | FOCUS-10, UX-30, UX-36, SET-02 | fails: no favorites |
| J-13 | Recover from playback failure | a channel that is not on → dots after 1.5 s → retries → reconnecting screen with "OK  Back to N · name" / "OK  Watch N · name" → OK takes the way out; network lost → "No network connection" | PLAY-04..06, UX-15, UX-16, NAV-11 | mostly expected to pass; dots appear at once |
| J-14 | Exit and relaunch | Back in the list → app ends; relaunch → picture on the same channel, list and settings as left; Home and back → retune | NAV-14, NAV-28, PLAY-02, PLAY-07, SET-17 | partly: last channel restored, but via Probe home |
| J-15 | Restore preferences | set text size Large, PIN, Opens on a chosen channel, refresh 24 h; relaunch → all kept; PIN asked on hold OK | SET-04..14, UX-41, UX-48 | fails: no preferences |
| J-16 | Configure and use M3U | quick setup LINK (or Settings › Playlists › A link) → Add the link → Checking → Added / All set; bad link → describeProblem words, "Nothing was changed."; same link again → "Already saved"; second playlist → "Use this playlist" | UX-06, IPTV-05..08, IPTV-01, IPTV-17 | fails: one source, probe words |

Keys per journey must be the same count on both platforms (spec, "functional vs UX parity"): the
runner records the count and fails a journey whose count differs.

## 4.3 Final UX parity validation report

Not producible yet, by design: the spec asks for it after phase F, from journeys run on Samsung TVs.
Its gate, from the spec's parity table:

| Dimension | Required | Now |
|---|---|---|
| User journeys | 100 % | 0 of 16 pass (J-06 and J-08 expected to, unverified) |
| Remote-control semantics | 100 % | doc 02 §2.3: 8 of 21 key/context pairs match by code review (not yet tested); 13 differ, are partial, missing or blocked |
| Navigation transitions | 100 % | screen hierarchy DIFFERENT (§2.1) |
| Focus behaviour | 100 % | 0 of 15 rows IDENTICAL |
| Screen hierarchy | 100 % | DIFFERENT |
| IPTV configuration journey | 100 % | J-02, J-03, J-16 fail |
| Visual appearance | maximum achievable | measured differences in CMP-02, CMP-03 |
| Playback engine | platform-specific | AVPlay controller kept |
| Playback performance | validated independently | PRODUCTION-READINESS.md, TEST-PROTOCOL.md |
