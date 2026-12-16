# 4. Journeys, screenshot comparison and validation

## 4.1 Screenshot comparison report

### Method

- **Android references.** The only Android TV captures that exist are the Google Play listing's, in
  the FluxTV repository: `play/graphics/tv-*.{jpg,png}` and `play/trailer/*.png`, 1920 × 1080, from
  an Android TV emulator at density 320 (1 dp = 2 px) or a MiniX box (`play/README.md`). They are
  **not from the baseline commit**: `tv-3-channels.jpg` has a 774 dp list panel where the source
  has 844 dp, and an older hint strip. They show the look; for geometry and words the source wins,
  and they must be recaptured (R-list below, decision D-08). Phase E draws them from the source
  instead ("Phase E: measured against Android" below).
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
| `tizen-B02-settings-playlists-first.jpg` | Settings › Playlists with nothing saved (phase B's interim form; after phase D it is reached from the quick setup's More options in Settings, see phase D) | R-15 (first run) |
| `tizen-B03-settings-menu.jpg` | "MotionTV Settings" menu, Playlists focused, its panel | A-09 |
| `tizen-B04-no-channels.jpg` | no-channels hint, "No channels yet" / Open Settings (no longer on a first start: the quick setup opens instead) | R-06 |
| `tizen-B05-banner.jpg` | picture with the banner (no codec line) | A-06 |
| `tizen-B06-channel-list.jpg` | channel list, playing channel focused, white outline | A-08, R-19 |
| `tizen-B07-list-rail.jpg` | channel list, focus on the rail | R-19 |
| `tizen-B08-number-entry.jpg` | number entry "12", Film Five, OK to watch | R-09 |
| `tizen-B09-no-channel.jpg` | transient "No channel 99" | R-09 |
| `tizen-B10-hold-ok.jpg` | hold-for-Settings ring, "Keep holding OK for Settings" | R-10 |
| `tizen-B11-updates.jpg` | Settings › Updates, Samsung Apps wording | A-09 (menu), Updates to recapture |

### Phase C and D captures (viewer build)

Taken the same way, by the same run; copies in [`screenshots/phase-c/`](screenshots/phase-c) and
[`screenshots/phase-d/`](screenshots/phase-d). The phase-b copies of B02, B03 and B05 are kept
as they were; phase-d holds them again as the screens look after phase D. C01 and C02 (Not added and
Added in Settings › Playlists › A link) are no longer taken: J-16 now goes through the quick setup
(D14, D16). Phase E compares fifteen of them with Android (below).

| Capture | Screen | Compare with |
|---|---|---|
| `tizen-C01-not-added.jpg` | Settings › Playlists › A link, Not added (phase C run) | R-05 |
| `tizen-C02-added.jpg` | Settings › Playlists, Added, TV in 5 s (phase C run) | R-15 |
| `tizen-C03-favorite.jpg` | list, "“name” added to Favorites", ★ | R-11 |
| `tizen-C04-login.jpg` | Settings › Playlists › A login, the three fields | R-15 |
| `tizen-C05-added-not-in-use.jpg` | a second playlist added, Use this playlist | R-15 (two saved) |
| `tizen-C06-saved-playlists.jpg` | Saved playlists, IN USE | R-15 (two saved) |
| `tizen-C07-now-using.jpg` | the Switched card after Use this playlist | R-15 |
| `tizen-C08-guide-status.jpg` | a playlist's page with its TV guide status | R-15 |
| `tizen-D01-list-programmes.jpg` | list rows with what is on and the minutes left | R-19 |
| `tizen-D02-more-now-next.jpg` | More: Now, the bar, Next, Watch | R-12 |
| `tizen-D03-search-typing.jpg` | Find a channel while typing, "Find “hit”" | R-19 (search) |
| `tizen-D04-banner-now-next.jpg` | banner with Now and Next, the clock card | A-06 |
| `tizen-D05-more-no-guide.jpg` | More with no guide: the gap card | R-13 |
| `tizen-D06-channels-favorites.jpg` | Settings › Channels & favorites, Show only favorite channels on | R-16 |
| `tizen-D07-preferences-text-size.jpg` | Settings › Preferences, Text size on TV, its panel | R-17 |
| `tizen-D08-list-large-text.jpg` | channel list at Large text | R-19 (125 %) |
| `tizen-D09-start-channel.jpg` | Choose the channel MotionTV opens on | R-17 (Opens on) |
| `tizen-D10-pin.jpg` | Enter settings PIN, "Incorrect PIN" | R-14 |
| `tizen-D11-diagnostics.jpg` | Settings › Diagnostics, History focused | R-18 |
| `tizen-D12-quick-setup-choose.jpg` | quick setup CHOOSE, "Step 1 of 3", login card focused | A-01 (START: not on Tizen, LIM-01); CHOOSE to recapture |
| `tizen-D13-quick-setup-sign-in.jpg` | quick setup SIGN_IN, Server address focused | A-03 |
| `tizen-D14-quick-setup-not-added.jpg` | quick setup LINK, Not added, focus on Add the link | R-02, R-05 |
| `tizen-D15-quick-setup-loading.jpg` | Loading your channels, "Step 2 of 3" | R-03 |
| `tizen-D16-quick-setup-all-set.jpg` | All set, 12 live channels, TV in 5 s, Watch live TV now focused | R-04 |
| `tizen-D17-list-no-network.jpg` | channel list with "No network connection" under the title | R-08, R-19 |
| `tizen-D18-playlists.jpg` | Playlists over the picture, the focus on the one watched | R-20 |
| `tizen-D19-name-slides.jpg` | channel list, the focused row's cut name sliding, both edges faded | R-21 |
| `tizen-D20-short-guide-more.jpg` | More on an account's channel its xmltv.php lacks: Now and Next from get_short_epg | — (Android shows the gap card there, R-13) |
| `tizen-B02-settings-playlists-first.jpg` | Settings › Playlists, nothing saved (from More options in Settings) | R-15 (first run) |
| `tizen-B03-settings-menu.jpg` | "MotionTV Settings" menu in Android's order, Playlists focused | A-09 |
| `tizen-B05-banner.jpg` | the TV started by itself after All set, banner | A-06 |

### Phase E: measured against Android

**The references.** D-08 planned a recapture on the Play AVD; the build machine has no KVM, so no
Android emulator runs there. The references are drawn instead from FluxTV's own TV composables at
`69d97c83` on the JVM (Robolectric, native graphics, 960 × 540 dp at xhdpi: 1920 × 1080 px, 2 px
per dp), with the journeys' channels, programmes and states, over the same white picture
(`tools/android-references`, which says how to make them again; FluxTV is not modified). They are
the composables' own drawing; they lack the device around them (no system bars on the TV app
anyway, no video plane), and Robolectric's Roboto is 2.138 where Android 12+ TVs have Roboto 3. A
capture on an Android TV can confirm them later.

**The measurement.** `tools/parity-measure.py` pairs each text of the Android picture with the
Tizen one (both dump every text and its box: the render's semantics, `PARITY_DUMP=1` for the
journeys) and measures its ink: left edge, top, height, width and colour against the box's
background, flagging a difference over 4 px. The side-by-side images are in
[`screenshots/phase-e/`](screenshots/phase-e) (Android left, Tizen right, half size).

| Image | Android | Tizen | Texts | Largest difference (x, top, height, width) | Beyond 4 px, and why |
|---|---|---|---|---|---|
| `cmp-R19-D01.jpg` | R-19 two-line rows with programmes | D01 | 23 | 2, 2, 2 px; widths below | the focused programme, sliding in the Tizen capture (taken after the 1 s rest; the render at 0.6 s); the hint strip, 10 px of 1 270 |
| `cmp-R19-B06.jpg` | R-19 rows with no guide | B06 | 23 | 1, 0, 1 px | the hint strip, 10 px of 1 270 |
| `cmp-R19-E01.jpg` | R-19 the categories | E01 | 22 | 1, 1, 1 px | the hint strip, 7 px |
| `cmp-R19-B07.jpg` | R-19 the rail | B07 | 23 | 1, 0, 1 px | none (the "4" box of the render takes in the "A" beside it: 93 px is the tool's) |
| `cmp-R08-D17.jpg` | R-08 the list without network | D17 | 24 | 2, 2, 2 px | the focused programme sliding; the hint strip |
| `cmp-R12-D02.jpg` | R-12 More, Now and Next | D02 | 22 | 1, 2, 2 px | More's hint strip, 11 px. The times under the bar move "40 min left": both lay the three out with equal gaps (Android's widths put Tizen's at 1 170.5 px, Android's is at 1 170) |
| `cmp-R13-D05.jpg` | R-13 More with no guide | D05 | 21 | 1, 2, 1 px | More's hint strip, 11 px |
| `cmp-R06-D04.jpg` | R-06 banner with Now and Next, clock card | D04 | 8 | 2, 0, 0, 2 px | none |
| `cmp-R06-B05.jpg` | R-06 banner with no guide | B05 | 3 | 1, 0, 0, 1 px | none |
| `cmp-R09-B08.jpg` | R-09 number entry "12" | B08 | 4 | 0, 2, 0, 1 px | none |
| `cmp-R11-B09.jpg` | R-11 "No channel 99" | B09 | 1 | 0 px | none |
| `cmp-R10-B10.jpg` | R-10 hold OK for Settings | B10 | 1 | 1, 0, 0, 4 px | none |
| `cmp-R20-D18.jpg` | R-20 Playlists | D18 | 8 | 2, 0, 1, 3 px | none |
| `cmp-R19-D08.jpg` | R-19 the list at 125 % | D08 | 24 | 1, 2, 1 px | the hint strip, 8 px wider |
| `cmp-R19-E02.jpg` | R-19 the list at 150 % | E02 | 24 | 1, 3, 1 px | the hint strip, 12 px |

Colours, measured on the same pixels: the focused row's fill #29b0da on Android, #29b0db on Tizen;
its border 229 and 230; the list's panel over the white picture #14181f and #151820; the muted
texts within 2 levels.

What the measurements changed (each fixed, then measured again):

- **Typeface (D-03).** Roboto 3.015 is bundled (`app/fonts`, OFL), with the nine symbols Android
  draws from Noto Sans Symbols (▶ ◀ ▲ ▼ ★ → ⏭ ⏮ ✓), subset from Android's own font (1.3 KB). The
  package grows by 231 KB (282 KB to 513 KB zipped). The first paint on a 2017–2019 TV is still
  to measure (phase F).
- **The hint strip's line** is 55 px, not 47: Android and Chromium both grow the line to the symbol
  font's ascent and descent. The list's body is 771 px.
- **Focus.** Every focused control carries Material's focused state layer, black at 10 % over the
  fill and the border, as `brightness(0.9)`; not text fields or Diagnostics' entries, which have
  no ripple on Android.
- **Larger text.** Compose turns sp into dp by its non-linear tables from a scale of 1.03 on: at
  125 % a 22 sp name is 24.5 sp (49 px), not 27.5; at 150 %, 27 sp (54 px). Rows, headers and
  lines follow (`spToDp` in `src/app/textScale.ts`): two-line rows 142, 147 and 160 px.
- **Rows with no programme line** while no guide has been read are 153 px at 150 % (160 with a
  programme), as Android draws the second line only for a programme. In a guide, a row with nothing
  on keeps the line's 160 px (Android 153), so that the list scrolls without measuring each row:
  a difference at 150 % only, recorded in UX-27.
- **The slide.** A focused line that slides is measured again when its place changes width, as
  Android's: with More open, the programme fits and rests whole.
- **Favorites' count** after a favorite made in Settings › Channels & favorites (it showed 0 beside
  the row's ★).

What is left:

- the hint strips are 0.5–0.8 % narrower on Tizen (0.6 % wider at 125 %), 3 to 12 px: the two
  Roboto versions' advance widths, a limit of the JVM reference, to check on an Android TV;
- the sliding line, compared only at rest: the render is taken before the 1 s rest;
- Settings, the PIN gate, the quick setup and the start-up screen: measured next (below);
- not compared yet: the reconnecting screens (rendered, R-07, but the journeys have no Tizen
  capture of them) and the slide as a video (R-21);
- the captures are desktop Chromium's: Chromium 47–76 on the TVs may lay text out differently
  (phase F, LIM-02). The mock's empty plug-in shows "Couldn't load plugin" faintly through the
  95 % panel; a TV has its video plane there.

### Phase E: Settings and the quick setup, measured against Android

**The references.** The same JVM render, now with the app's own screens: `AdminScreen` and
`WelcomeScreen` with a real `AppViewModel`, the journeys' settings and channels passed in as the
state, and the remote's keys sent to the activity (▼, ▶, OK, Back, digits) to reach each page as
the journeys do. They are the `play` build's (MotionTV, Google Play's Updates wording, no
self-update): `testBuildType = "play"`. Two things the device would give are set: keys, not touch,
before the first screen is composed (each page asks for its first focus as it opens), and
"Display over other apps" granted, as on a TV where Start with the TV works. Preferences asks the
app for its Shizuku helper, which the play build never runs; the render hands it one that does
nothing, as the app's own `Application` would start WorkManager. Side by side:
[`screenshots/phase-e/`](screenshots/phase-e), `cmp-R01-B01.jpg` to `cmp-R04-D16.jpg`.

| Image | Android | Tizen | Texts | Largest difference (x, top, height, width) | Beyond 4 px, and why |
|---|---|---|---|---|---|
| `cmp-R01-B01.jpg` | R-01 starting | B01 | 2 | 1, 0, 0, 2 px | none |
| `cmp-R15-B02.jpg` | R-15 Settings on Playlists, nothing saved | B02 | 13 | 2, 0, 0, 4 px | the tiles: Android has three (phone, link, login), Tizen two (LIM-01), and Android's "Got both?" line (D-05); the demo button sits 62 px higher for both |
| `cmp-A09-B03.jpg` | A-09 the menu | B03 | 17 | 1, 0, 0, 2 px | the panel's facts 50 px higher: its description is a line shorter, with no phone (LIM-01) |
| `cmp-A09-B11.jpg` | Updates | B11 | 4 | 0, 0, 1, 2 px | none; Tizen has Samsung's wording and no store button (D-06, UX-46) |
| `cmp-R14-D10.jpg` | R-14 PIN, Incorrect PIN | D10 | 6 | 0, 0, 0, 2 px | none |
| `cmp-R16-D06.jpg` | R-16 Channels & favorites | D06 | 16 | 1, 1, 1, 4 px | its first line 7 px narrower (1 %) |
| `cmp-R17-D07.jpg` | R-17 Preferences, Text size at Large | D07 | 18 | 1, 0, 1, 3 px | no Even volume or Match refresh rate (D-04): the rows under them 2 rows higher |
| `cmp-R17-D09-start-with-tv.jpg` | R-17 Start with the TV | D09 | 11 | 0, 1, 1, 3 px | as above, and the guidance in place of the switch (D-04, LIM-16) |
| `cmp-R17-D09-start-channel.jpg` | R-17 the channel it opens on, 7 typed | D09 | 19 | 1, 0, 0, 4 px | the first row, cut by the list's top in both, measured on different slices |
| `cmp-R18-D11.jpg` | R-18 Diagnostics as it opens | D11 | 14 | 1, 0, 1, 3 px | the figures AVPlay does not give are left out (UX-45), so the rows under Audio codec are higher; Tizen's are a played channel's |
| `cmp-R02-D12.jpg` | R-02 What did your provider send you? | D12 | 12 | 1, 1, 1, 3 px | no "Use my phone instead" (LIM-01): More options in Settings centred alone; the login card says "Brings live TV." (D-05) |
| `cmp-R02-D13.jpg` | R-02 the sign-in | D13 | 11 | 1, 1, 1, 3 px | none |
| `cmp-R05-D14.jpg` | R-05 the link, not added | D14 | 10 | 1, 1, 1, 4 px | none (the link's box in the render takes in the field's icon: 67 px is the tool's) |
| `cmp-R03-D15.jpg` | R-03 Loading your channels | D15 | 6 | 3, 1, 1, 2 px | its line 9 px narrower (0.6 %) |
| `cmp-R04-D16.jpg` | R-04 All set | D16 | 10 | 4, 1, 1, 2 px | none |

Colours, on the same pixels: focused fills #29b0da and #29b0db, their border 229 and 230 (the
state layer of phase E); fields, cards and panels the same values.

What the measurements changed (each fixed, then measured again):

- **Borders take no room.** Compose draws `Modifier.border` over a control, inside its size; the
  Tizen controls had CSS borders, 6 px on each side, which made every menu row, button, toggle,
  field, card and saved playlist 12 px larger, and moved their text 6 px. They are inset shadows
  now, as the channel rows already were, with Android's paddings (the quick setup's cards had
  theirs cut to make up for the border, and two pages kept 6 px of room for it). Compose draws a
  border after what it holds, so a saved playlist's in-use ring lies over its focused row's edge.
- **The quick setup's header.** In Android's `Header` Row the name weighs 1 without filling and the
  space after it weighs 1, so the space is half of what the fixed parts leave and the rest stays
  empty after "Step 1 of 3", which ends at 1 411 px, not at the right edge. A hidden copy of the
  name and a last fill make CSS share it the same way.
- **Text with a line height.** Compose trims the extra line height above a paragraph's first line
  and below its last (`TvPanelText`, 18 sp on 25 sp); CSS keeps half of it at each end: the panels'
  text sat 4 px low and their options 8 px. Playlists' texts have no line height on Android:
  Roboto's own, not 1.3.
- **Sizes and gaps from the source:** the menu's divider (8 dp and spacedBy, 50 px), the PIN field
  at 35 % of the whole screen (Android draws the PIN gate outside Settings' frame), the text field's
  103 px, the loading line's 72 px (a 4 dp spacer between two 16 dp gaps), the start channel
  page's 8 dp and 12 dp, the 10 dp above every hint, the 64 dp number column of Settings' channel
  lists (only TV's list narrows it to 58), the failure card's 14 dp.
- **Diagnostics' figures** are 18 sp with 6 dp above and below, as Android's `InfoRow`: Tizen had
  them at 17 sp and 3 dp, smaller and closer than Android's, which spec §4.2 does not allow. Its title scrolls with the history, as the first
  item of Android's list, and the page opens with Check this channel drawn focused.
- **The text size preview** wraps as Android's: every line shown, not cut with an ellipsis.
- **The typed number** on the start channel page is at the end of the title's line.

What is left: the differences above that come from D-04, D-05, D-06 and LIM-01, each recorded;
widths 0.5–1 % apart (the two Roboto versions); and the captures being desktop Chromium's (phase F).

### Recapture list (from commit `69d97c83`, Play AVD: `hw.screen=no-touch`, 1920 × 1080, density 320, D-pad)

Rendered in phase E (above): R-01 to R-20, from the source on the JVM rather than the AVD (R-07's reconnecting screens without a Tizen capture to compare yet; R-21 is a video).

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
| R-10 | hold-for-Settings ring, both texts | R-20 | Playlists over the picture, and the rail with Playlists (Let viewers switch playlists on) |
| | | R-21 | a focused row with a cut name, and one with a cut Arabic name, before, during and after a slide (a video: the timing is the point) |

## 4.2 End-to-end journey suite

Each journey lists the viewer's keys and what Android does at each step (doc 01). The same keys are
sent to Tizen; a journey passes when every step's screen, focus, words and playback match. "Tizen
after phase D" says what the desktop journey runner checked (**DJ**, §4.2.1). Where it has no step,
the column gives a prediction by code review. Neither is a run on a TV.

Runners: the desktop journey runner (Playwright + `dev/mock-tizen.js` + the probe lab's mock
playlist and Xtream panel) for logic and words; the physical TV with the remote for the final
report. Evidence per run: the key log, a capture per step (web layer), the app's records with
credentials redacted.

| J | Journey | Keys and Android result | Matrix rows | Tizen after phase D |
|---|---|---|---|---|
| J-01 | First launch, no source | Launch → Starting → quick setup START, focus "Use the remote instead" (no key) | UX-01..03, UX-10 | differs at step 2 by design until D-01 is settled: start-up screen, then the quick setup on CHOOSE ("Step 1 of 3", A user name and password focused, "Back: leave MotionTV"), with no START or PHONE page (LIM-01) (DJ, tizen-B01, D12). More options in Settings opens Settings › Playlists, and Back from Settings comes back to the quick setup (tizen-B02, B03) |
| J-02 | Configure Xtream | OK → CHOOSE (login card focused) → OK → SIGN_IN (Server address focused); type the three fields; Sign in. Wrong address → "That is not a server address…"; missing user → "Enter the user name and password your provider gave you." | UX-04, UX-05, IPTV-02, FOCUS-13 | partly, DJ: in the quick setup, OK on the login card opens SIGN_IN with Server address focused (tizen-D13); Sign in with nothing typed says Not added and keeps the focus on Sign in (unit test). In Settings › Playlists › A login the three fields are typed with the TV keyboard, the password as dots with "Show the password", a missing password gives Android's words, and Sign in adds (tizen-C04). The wrong-address words are unit-tested only |
| J-03 | Authenticate and load | after Sign in: "Signing in…" at once → "Loading your channels" → All set (counts, Watch live TV now focused, TV in 5 s) → picture, first channel, banner | UX-07, UX-08, IPTV-03, IPTV-04, FOCUS-15 | partly, DJ: from Settings, "Signing in…", then Added with the channel count, TV starting in 5 s, Use this playlist and Watch now; TV on the account's first channel (tizen-C05). Loading and All set in the quick setup are checked with a link (J-16, tizen-D15, D16); a login through the quick setup is not run yet |
| J-04 | Open Live TV | relaunch with a playlist: Starting → picture on the last channel, no key | NAV-29, PLAY-01 | DJ passes: start-up screen, then the picture on the last channel with no key |
| J-05 | Browse categories | OK → list on the playing channel's group; ◀ → categories; ▲ ▼ (channels follow after 140 ms); ▶ → channels, focus kept per list; ◀ ◀ → rail (fresh press only); ▶ back | FOCUS-02..07, UX-23, IPTV-11 | DJ passes for the 140 ms preview, focus kept per list, ◀ ◀ to the rail; no Favorites / All channels (phase C) |
| J-06 | Move focus without retuning | in the list, ▲ ▼ through 20 channels and categories: nothing tunes, the picture keeps playing | FOCUS-01 | DJ passes: moving the focus tunes nothing |
| J-07 | Select and play | OK on a channel → tune, list closes, banner 4.5 s; ◀ banner; ▶ toggles it; Info toggles it | PLAY-03, NAV-06, NAV-07, UX-12 | DJ passes: OK tunes the focused channel, the list closes, the banner shows; Info shows it, Guide hides it; banner look differs (UX-12) |
| J-08 | Open and close the channel list | OK opens; OK on the playing channel closes with banner and no retune; Back on the picture opens | NAV-09, FOCUS-09 | DJ passes: OK opens; OK on the playing channel closes with the banner and no retune; Back on the picture opens |
| J-09 | Open and close More | ▶ on a channel → More for that channel; ▲ ▼ More follows; ◀ closes; ▶ again; Back closes More (list stays) | UX-38, UX-39, FOCUS-11, NAV-15 | partly, DJ: ▶ on a channel opens More for it, with Now, the bar, Next and Watch (tizen-D02); ◀ closes it; with no guide, the gap card (tizen-D05). More following ▲ ▼ and Back closing it are in the code (unit tests), not run |
| J-10 | Back through nested states | Settings › Preferences › When MotionTV opens: Back → Preferences (Opens on focused) → Back → menu (Preferences focused) → Back → picture; list: Back leaves the app | NAV-13, NAV-14, NAV-24..26, FOCUS-14 | passes, DJ: hold OK → Settings; Updates → Back → menu on Updates → Back → TV, tuned again; Menu key; Preferences › Opens on › Choose the channel → Back → Preferences (Opens on focused) → Back → menu (Preferences focused) (tizen-D09) |
| J-11 | Change channels with shortcuts | CH+ ×1 tunes at once; CH+ ×4 quickly → banners, last tuned after 700 ms; held CH+ → paced; in the list CH− zaps and closes it; digits "1","2" → number entry → OK; PRE-CH → previous channel | NAV-01..04, NAV-17..19 | DJ passes: CH+ tunes at once; CH− in the list zaps and closes it; digits, OK, "No channel 99"; PRE-CH and back; quick and held CH+ pacing by unit tests (unchanged since phase A) |
| J-12 | Add and remove favorites | in the list hold OK on a channel → ★ and "“name” added to Favorites"; Favorites count +1; in Favorites hold OK → removed, focus to the neighbour; "No favorite channels yet." | FOCUS-10, UX-30, UX-36, SET-02 | passes, DJ: OK held marks ★ and says "“name” added to Favorites"; Favorites counts it; removing the last one there says "No favorite channels yet." (tizen-C03); Settings › Channels & favorites marks and lists them, with Show only favorite channels (tizen-D06). Focus moving to the neighbour when others are left is in the code, not yet checked |
| J-13 | Recover from playback failure | a channel that is not on → dots after 1.5 s → retries → reconnecting screen with "OK  Back to N · name" / "OK  Watch N · name" → OK takes the way out; network lost → "No network connection" | PLAY-04..06, UX-15, UX-16, NAV-11 | dots after 1.5 s per channel (unit tests); reconnecting screen and way out unchanged since phase A; not in the runner yet |
| J-14 | Exit and relaunch | Back in the list → app ends; relaunch → picture on the same channel, list and settings as left; Home and back → retune | NAV-14, NAV-28, PLAY-02, PLAY-07, SET-17 | DJ passes: Back in the list leaves the app; opened again, TV on the same channel with no key |
| J-15 | Restore preferences | set text size Large, PIN, Opens on a chosen channel, refresh 24 h; relaunch → all kept; PIN asked on hold OK | SET-04..14, UX-41, UX-48 | passes, DJ, except the refresh interval after a relaunch: Text size Large, kept and drawn larger in the list (tizen-D07, D08); Opens on a chosen channel, kept, and the TV opens on it (tizen-D09); a Settings PIN, then asked on hold OK, with "Incorrect PIN" (tizen-D10); Diagnostics (tizen-D11). Even volume, Maximum quality and Match refresh rate are not there (D-04) |
| J-16 | Configure and use M3U | quick setup LINK (or Settings › Playlists › A link) → Add the link → Checking → Added / All set; bad link → describeProblem words, "Nothing was changed."; same link again → "Already saved"; second playlist → "Use this playlist" | UX-06, IPTV-05..08, IPTV-01, IPTV-17 | passes, DJ, through the quick setup LINK: Not added with Android's words, the link kept and the focus on Add the link (tizen-D14); Loading your channels (tizen-D15); All set with the count, Watch live TV now focused, TV by itself after 5 s (tizen-D16, B05). From Settings › Playlists: Already saved; Saved playlists and Use this playlist (tizen-C06, C07); the account's guide on its playlist page (tizen-C08) |

Keys per journey must be the same count on both platforms (spec, "functional vs UX parity"): the
runner records the count and fails a journey whose count differs.

### 4.2.1 Desktop journey runner

`npm run journeys` builds the viewer build and runs `dev/journeys.js`. The runner does the
following:

- serves `app/` with `dev/mock-tizen.js` and a 12-channel playlist in three groups (News, Sport,
  Films), a mock Xtream panel and a TV guide;
- delays the app's config file, so the start-up screen is on screen long enough to check, and the
  playlist once, so the quick setup's Loading page is too;
- sends the TV's own key codes, the same `keydown` / `keyup` events a remote gives (Back 10009,
  CH± 427 / 428, Info 457, Guide 458, PRE-CH 10190, Menu 18, digits 48–57), and holds OK by
  repeating keydown every 100 ms;
- checks each step's words, focus and the stream the mock player was asked to open;
- saves the captures listed in §4.1.

Last run (phase E): **148 of 148 checks passed** (137 after phase D; phase E added the
categories' and 150 % captures with the 150 % row and text sizes, Favorites' count after a
favorite made in Settings, the programme resting whole once More is open, the Start with the
TV guidance, and, from the Settings measurements, the menu's rows (100 px, 108 apart), "Step 1 of
3" at 1 411 px, the text size preview wrapped, and Diagnostics opening on Check this channel), over J-01 (as far as D-01 allows), J-04, J-05,
J-06, J-07, J-08, J-10, J-11, J-12, J-14, J-15 and J-16 (through the quick setup), with J-02, J-03
and J-09 partly; and the phase D sections: a cut name that keeps its "…" while the focus has just come, then slides leftwards at 40 dp a second (UX-33, measured in the browser), what is on in the list, its clock at the time service's time (the
service answered by the runner, an hour ahead of the browser's UTC), the connection badge, Playlists (Settings' switch, the rail, the chooser, a switch and back), More, Find a channel, the banner's
Now and Next, the account's short guide for a channel its xmltv.php lacks (the banner and More, asked once, for the channel stopped on only), More with no guide, and the account's guide (xmltv.php, gzipped). J-13 is not in the
runner.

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
| User journeys | 100 % | 0 of 16 run on a TV; on the desktop (DJ), J-04, J-05, J-06, J-07 (logic), J-08, J-10, J-11, J-12, J-14, J-15 (but the refresh interval) and J-16 pass; J-01 (D-01), J-02, J-03 and J-09 partly; J-13 not in the runner |
| Remote-control semantics | 100 % | doc 02 §2.3: 23 of 24 key/context pairs match in code and desktop journeys (NOT TESTED on a TV); 1 PARTIAL (Back on the quick setup's first page, LIM-01) |
| Navigation transitions | 100 % | doc 02 NAV: 27 of 30 NOT TESTED, 2 PARTIAL, 1 NOT IMPLEMENTED (NAV-27) |
| Focus behaviour | 100 % | 0 of 15 rows IDENTICAL; all 15 NOT TESTED (in code and desktop journeys, not on a TV) |
| Screen hierarchy | 100 % | PARTIAL: Android's modes in the viewer build; the quick setup without START and PHONE (LIM-01); Settings with all its sections, Preferences without Even volume, Maximum quality and Match refresh rate (D-04); live TV only (D-05) (doc 02 §2.1) |
| IPTV configuration journey | 100 % | J-16 passes through the quick setup, J-02 and J-03 partly (DJ); no phone setup (D-01 spike); nothing run on a TV |
| Visual appearance | maximum achievable | measured differences in CMP-02, CMP-03 (phase A); phase B, C and D captures not yet compared (D-08); the typeface differs until Roboto is bundled (UX-50, D-03, phase E) |
| Playback engine | platform-specific | AVPlay controller kept |
| Playback performance | validated independently | PRODUCTION-READINESS.md, TEST-PROTOCOL.md |
