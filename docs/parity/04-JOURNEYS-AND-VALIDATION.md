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

### Phase B captures (viewer build)

`npm run journeys` saves a capture at each of these steps. The copies in
[`screenshots/phase-b/`](screenshots/phase-b) were made by that run. They are taken in Playwright's
Chromium at 1920 × 1080, so they show the web layer only, with the mock's white plug-in where the
picture would be (LIM-02). They are not compared with Android yet, because the Android references
are still to be recaptured (D-08). The last column names the capture each one will be compared
with.

| Capture | Screen | Compare with |
|---|---|---|
| `tizen-B01-starting.jpg` | start-up screen, "Starting television…" | R-01 |
| `tizen-B02-settings-playlists-first.jpg` | Settings › Playlists on first launch (interim form) | R-15 (first run); A-01 for the quick setup that replaces it in phase D |
| `tizen-B03-settings-menu.jpg` | "MotionTV Settings" menu, Playlists focused, its panel | A-09 |
| `tizen-B04-no-channels.jpg` | no-channels hint, "No channels yet" / Open Settings | R-06 |
| `tizen-B05-banner.jpg` | picture with the banner (no codec line) | A-06 |
| `tizen-B06-channel-list.jpg` | channel list, playing channel focused, white outline | A-08, R-19 |
| `tizen-B07-list-rail.jpg` | channel list, focus on the rail | R-19 |
| `tizen-B08-number-entry.jpg` | number entry "12", Film Five, OK to watch | R-09 |
| `tizen-B09-no-channel.jpg` | transient "No channel 99" | R-09 |
| `tizen-B10-hold-ok.jpg` | hold-for-Settings ring, "Keep holding OK for Settings" | R-10 |
| `tizen-B11-updates.jpg` | Settings › Updates, Samsung Apps wording | A-09 (menu), Updates to recapture |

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
after phase B" says what the desktop journey runner checked (**DJ**, §4.2.1). Where it has no step,
the column gives a prediction by code review. Neither is a run on a TV.

Runners: the desktop journey runner (Playwright + `dev/mock-tizen.js` + the probe lab's mock
playlist and Xtream panel) for logic and words; the physical TV with the remote for the final
report. Evidence per run: the key log, a capture per step (web layer), the app's records with
credentials redacted.

| J | Journey | Keys and Android result | Matrix rows | Tizen after phase B |
|---|---|---|---|---|
| J-01 | First launch, no source | Launch → Starting → quick setup START, focus "Use the remote instead" (no key) | UX-01..03, UX-10 | differs at step 2: start-up screen (DJ), then Settings › Playlists instead of the quick setup (phase D, D-01) |
| J-02 | Configure Xtream | OK → CHOOSE (login card focused) → OK → SIGN_IN (Server address focused); type the three fields; Sign in. Wrong address → "That is not a server address…"; missing user → "Enter the user name and password your provider gave you." | UX-04, UX-05, IPTV-02, FOCUS-13 | partly, DJ: Settings › Playlists › A login (the quick setup comes in phase D): the three fields typed with the TV keyboard, the password as dots with "Show the password"; a missing password gives Android's words; Sign in and add (tizen-C04) |
| J-03 | Authenticate and load | after Sign in: "Signing in…" at once → "Loading your channels" → All set (counts, Watch live TV now focused, TV in 5 s) → picture, first channel, banner | UX-07, UX-08, IPTV-03, IPTV-04, FOCUS-15 | partly, DJ: "Signing in…", then Added with the channel count, TV starting in 5 s, Use this playlist and Watch now; TV on the account's first channel (tizen-C05). No quick-setup "All set" screen until phase D |
| J-04 | Open Live TV | relaunch with a playlist: Starting → picture on the last channel, no key | NAV-29, PLAY-01 | DJ passes: start-up screen, then the picture on the last channel with no key |
| J-05 | Browse categories | OK → list on the playing channel's group; ◀ → categories; ▲ ▼ (channels follow after 140 ms); ▶ → channels, focus kept per list; ◀ ◀ → rail (fresh press only); ▶ back | FOCUS-02..07, UX-23, IPTV-11 | DJ passes for the 140 ms preview, focus kept per list, ◀ ◀ to the rail; no Favorites / All channels (phase C) |
| J-06 | Move focus without retuning | in the list, ▲ ▼ through 20 channels and categories: nothing tunes, the picture keeps playing | FOCUS-01 | DJ passes: moving the focus tunes nothing |
| J-07 | Select and play | OK on a channel → tune, list closes, banner 4.5 s; ◀ banner; ▶ toggles it; Info toggles it | PLAY-03, NAV-06, NAV-07, UX-12 | DJ passes: OK tunes the focused channel, the list closes, the banner shows; Info shows it, Guide hides it; banner look differs (UX-12) |
| J-08 | Open and close the channel list | OK opens; OK on the playing channel closes with banner and no retune; Back on the picture opens | NAV-09, FOCUS-09 | DJ passes: OK opens; OK on the playing channel closes with the banner and no retune; Back on the picture opens |
| J-09 | Open and close More | ▶ on a channel → More for that channel; ▲ ▼ More follows; ◀ closes; ▶ again; Back closes More (list stays) | UX-38, UX-39, FOCUS-11, NAV-15 | fails: no More (phase D) |
| J-10 | Back through nested states | Settings › Preferences › When MotionTV opens: Back → Preferences (Opens on focused) → Back → menu (Preferences focused) → Back → picture; list: Back leaves the app | NAV-13, NAV-14, NAV-24..26, FOCUS-14 | partly, DJ: hold OK → Settings; Updates → Back → menu on Updates → Back → TV, tuned again; Menu key; no Preferences yet (phase D) |
| J-11 | Change channels with shortcuts | CH+ ×1 tunes at once; CH+ ×4 quickly → banners, last tuned after 700 ms; held CH+ → paced; in the list CH− zaps and closes it; digits "1","2" → number entry → OK; PRE-CH → previous channel | NAV-01..04, NAV-17..19 | DJ passes: CH+ tunes at once; CH− in the list zaps and closes it; digits, OK, "No channel 99"; PRE-CH and back; quick and held CH+ pacing by unit tests (unchanged since phase A) |
| J-12 | Add and remove favorites | in the list hold OK on a channel → ★ and "“name” added to Favorites"; Favorites count +1; in Favorites hold OK → removed, focus to the neighbour; "No favorite channels yet." | FOCUS-10, UX-30, UX-36, SET-02 | passes, DJ: OK held marks ★ and says "“name” added to Favorites"; Favorites counts it; removing the last one there says "No favorite channels yet." (tizen-C03). Focus moving to the neighbour when others are left is in the code, not yet checked |
| J-13 | Recover from playback failure | a channel that is not on → dots after 1.5 s → retries → reconnecting screen with "OK  Back to N · name" / "OK  Watch N · name" → OK takes the way out; network lost → "No network connection" | PLAY-04..06, UX-15, UX-16, NAV-11 | dots after 1.5 s per channel (unit tests); reconnecting screen and way out unchanged since phase A; not in the runner yet |
| J-14 | Exit and relaunch | Back in the list → app ends; relaunch → picture on the same channel, list and settings as left; Home and back → retune | NAV-14, NAV-28, PLAY-02, PLAY-07, SET-17 | DJ passes: Back in the list leaves the app; opened again, TV on the same channel with no key |
| J-15 | Restore preferences | set text size Large, PIN, Opens on a chosen channel, refresh 24 h; relaunch → all kept; PIN asked on hold OK | SET-04..14, UX-41, UX-48 | fails: no preferences (phase D) |
| J-16 | Configure and use M3U | quick setup LINK (or Settings › Playlists › A link) → Add the link → Checking → Added / All set; bad link → describeProblem words, "Nothing was changed."; same link again → "Already saved"; second playlist → "Use this playlist" | UX-06, IPTV-05..08, IPTV-01, IPTV-17 | passes, DJ, from Settings › Playlists › A link (the quick setup comes in phase D): Not added with Android's words (tizen-C01); Added, TV in 5 s (tizen-C02); Already saved; Saved playlists and Use this playlist (tizen-C06, C07); the account's guide on its playlist page (tizen-C08) |

Keys per journey must be the same count on both platforms (spec, "functional vs UX parity"): the
runner records the count and fails a journey whose count differs.

### 4.2.1 Desktop journey runner (phase B)

`npm run journeys` builds the viewer build and runs `dev/journeys.js`. The runner does the
following:

- serves `app/` with `dev/mock-tizen.js` and a 12-channel playlist in three groups (News, Sport,
  Films);
- delays the app's config file, so the start-up screen is on screen long enough to check;
- sends the TV's own key codes, the same `keydown` / `keyup` events a remote gives (Back 10009,
  CH± 427 / 428, Info 457, Guide 458, PRE-CH 10190, Menu 18, digits 48–57), and holds OK by
  repeating keydown every 100 ms;
- checks each step's words, focus and the stream the mock player was asked to open;
- saves the captures listed in §4.1.

Last run: **38 of 38 checks passed**, over J-01 (as far as phase B goes), J-04, J-05, J-06, J-07,
J-08, J-10 (partly), J-11, J-12, J-14 and J-16 (from Settings), with J-02 and J-03 partly (phase C).

The runner cannot show any of the following:

- AVPlay itself: the mock records what would be opened and plays nothing;
- which keys a real remote and TV give (LIM-05);
- the Samsung keyboard (LIM-03);
- timing on a 2017–2021 TV;
- how Chromium 47–76 draws the screens.

The key-count rule above is not enforced yet: the Android side of each journey has not been
recorded (D-08). These journeys therefore count as **DJ** evidence: a row with it stays NOT TESTED
until the same journey passes on a TV.

## 4.3 Final UX parity validation report

Not producible yet, by design: the spec asks for it after phase F, from journeys run on Samsung TVs.
Its gate, from the spec's parity table:

| Dimension | Required | Now |
|---|---|---|
| User journeys | 100 % | 0 of 16 run on a TV; on the desktop (DJ), J-04, J-05, J-06, J-07 (logic), J-08, J-11, J-12, J-14 and J-16 (from Settings) pass; J-01, J-02, J-03 and J-10 partly |
| Remote-control semantics | 100 % | doc 02 §2.3: 19 of 23 key/context pairs match in code and desktop journeys (NOT TESTED on a TV); 2 PARTIAL, 2 NOT IMPLEMENTED (More, favorites) |
| Navigation transitions | 100 % | doc 02 NAV: 23 of 30 NOT TESTED, 2 PARTIAL, 5 NOT IMPLEMENTED |
| Focus behaviour | 100 % | 0 of 15 rows IDENTICAL; 9 NOT TESTED, 1 PARTIAL, 5 NOT IMPLEMENTED |
| Screen hierarchy | 100 % | PARTIAL: Android's modes in the viewer build, no quick setup, Settings with two of its sections (doc 02 §2.1) |
| IPTV configuration journey | 100 % | J-16 passes from Settings › Playlists, J-02 and J-03 partly (DJ); the quick setup comes in phase D; nothing run on a TV |
| Visual appearance | maximum achievable | measured differences in CMP-02, CMP-03 (phase A); phase B captures not yet compared (D-08) |
| Playback engine | platform-specific | AVPlay controller kept |
| Playback performance | validated independently | PRODUCTION-READINESS.md, TEST-PROTOCOL.md |
