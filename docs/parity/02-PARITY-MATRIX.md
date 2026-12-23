# 2. Android → Tizen UX parity matrix

Baseline: Android FluxTV `69d97c83` (MotionTV `play` build, TV layout) against MotionTV-TizenOS
`1a10f53` (phase A); rows updated for phase B (the viewer and developer builds, the app shell, the
remote map, the list's focus rules, the overlays and the Settings frame), phase C (IPTV sources) and
phase D (the list, More, search, the banner, the Settings sections, the text size and the quick
setup), then phase E (measured against renders of Android's composables at `69d97c83`: doc 04
§4.1, "Phase E: measured against Android", then "Settings and the quick setup"). Behaviour references point into [01-ANDROID-UX-REFERENCE.md](01-ANDROID-UX-REFERENCE.md)
(§ numbers). Screenshot references are listed in
[04-JOURNEYS-AND-VALIDATION.md](04-JOURNEYS-AND-VALIDATION.md#41-screenshot-comparison-report).

## 2.0 Status rules

| Status | Meaning here |
|---|---|
| IDENTICAL | Matches, **with evidence**: a passing journey on a Samsung TV and, for anything visible, a screenshot comparison. *No row is IDENTICAL yet*: no journey has been run on a TV against this matrix. |
| NOT TESTED | Tizen implements it and reading both sources finds the same behaviour, but there is no journey or screenshot evidence yet. Unit tests alone do not count (spec §17.10). |
| PARTIAL | Part of the Android behaviour exists on Tizen; the rest is missing or differs as stated. |
| DIFFERENT | Tizen does something else. |
| NOT IMPLEMENTED | Tizen has nothing for it. |
| PLATFORM BLOCKED | Not reproducible as Android does it on Tizen, as far as is known; see the limitation register (LIM-n) for the evidence, how sure that is, and the alternatives that need approval. |

Validation methods: **J-nn** journey of the suite (doc 04), **SC** screenshot comparison,
**TV** check on a physical Samsung TV, **CR** code review, **UT** unit test, **SM** desktop smoke
(`npm run smoke`, developer build, mock AVPlay), **DJ** desktop journey (`npm run journeys`, viewer
build, mock AVPlay and remote: `dev/journeys.js`).

Abbreviations in the Android source column: `MA` `MainActivity.kt`, `VM` `ui/AppViewModel.kt`,
`EM` `ui/easymode/EasyModeScreen.kt`, `CL` `ui/easymode/ChannelListOverlay.kt`, `CM`
`ui/easymode/ChannelMore.kt` + `MoreGuide.kt`, `OV` `ui/easymode/Overlays.kt`, `CO`
`ui/components/Components.kt`, `WS` `ui/welcome/WelcomeScreen.kt`, `AS` `ui/admin/AdminScreen.kt`,
`PU` `ui/admin/PlaylistsUi.kt`, `SR` `data/settings/SettingsRepository.kt`, `CR*` 
`data/repository/ChannelRepository.kt`. Tizen: `live` `src/app/live.ts` (TV), `admin`
`src/app/admin.ts` (Settings), `starting` `src/app/starting.ts`, `shell` `src/app/shell.ts`, `screen`
`src/app/screen.ts`, `main` `src/app/main.ts` (viewer build), `devmain` `src/app/devmain.ts` and `ui`
`src/app/ui.ts` (developer build), `flavour` `src/app/flavour.ts`, `css` `app/css/app.css`, `pb`
`src/app/playback.ts`, `src` `src/app/sources.ts`, `set` `src/app/settings.ts`, `keys`
`src/platform/keys.ts`.

## 2.1 Screen hierarchy comparison

| Android (MotionTV TV) | Tizen viewer build (after phase D) | Status |
|---|---|---|
| STARTING → EASY on the start channel (returning viewer) | start-up screen → picture on the opening channel (chosen, else the last) | NOT TESTED |
| STARTING → WELCOME quick setup (first launch) | start-up screen → the quick setup; with a Settings PIN, Settings on Playlists, as Android | NOT TESTED |
| WELCOME: START · CHOOSE · SIGN_IN · LINK · Loading · All set | CHOOSE · SIGN_IN · LINK · Loading · All set; no START | PARTIAL (START: PLATFORM BLOCKED, LIM-01) |
| EASY picture with banner, clock card, notices, reconnecting | picture, banner with Now and Next, clock card, notices, reconnecting, no-channels hint | PARTIAL |
| EASY › CHANNEL_LIST (rail, search, categories, channels, More) | rail (Settings, and Playlists when Settings allows it; no Movies or Series, D-05), Find a channel, categories, channels, More | NOT TESTED |
| EASY › NUMBER_ENTRY | number entry | PARTIAL (no name badge) |
| EASY › PLAYLISTS chooser | Playlists over the picture, from the rail when Settings lets viewers switch playlists (tizen-D18) | NOT TESTED |
| ADMIN: PIN gate, MotionTV Settings menu and its 10 sections | PIN gate; menu with Playlists, Channels & favorites, Preferences (and its start-channel page), Diagnostics, Updates; Back to TV, Exit MotionTV | PARTIAL |
| — | probe *Phase 0/1 tests*, *Setup*, *Results and export*, *Device inventory*, *Diagnostic log* | developer build only (D-07); the viewer build has none |
| LIBRARY (Movies / Series) | `src/app/libraryScreen.ts` ([05](05-LIBRARY-AND-GUIDE.md)) | NOT TESTED |

## 2.2 Matrix

### UX — screens and visual

| ID | Feature / screen | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| UX-01 | Launch destination | VM `start`, `ui/FluxApp.kt` | STARTING, then TV / quick setup / Settings (§1.3) | — | main, shell | = Android | viewer build: the start-up screen, then TV on the opening channel; with no playlist and no PIN, the quick setup; with a PIN, Settings on Playlists (welcomeFits, phase D) | NOT TESTED | UT, DJ J-01, J-14 | — |
| UX-02 | Starting screen | `ui/startup/StartingScreen.kt` | "MotionTV" 56 sp accent, pulsing message, progress (§1.3) | R-01 | starting | = Android | "MotionTV" 112 px accent bold; pulsing "Starting television…" / "Preparing television…" with the download step under it; 20 s wait; no "No network" badge. Measured against R-01 (phase E): within 4 px. | PARTIAL | SC, J-14, DJ | — |
| UX-03 | Quick setup START (phone QR) | WS `TvStart`, `setup/PhoneSetupServer.kt` | QR + code, phone sends the playlist (§1.8) | A-01 | — | = Android | none: the quick setup starts on CHOOSE until the D-01 spikes are done | PLATFORM BLOCKED | TV | LIM-01 |
| UX-04 | Quick setup CHOOSE | WS `TvChoose` | three cards, login focused (§1.8) | A-02 | `src/app/welcome.ts` | = Android | three cards on a line, the sign-in focused, then More options in Settings (tizen-D12). Differences: no "Use my phone instead" (LIM-01); the sign-in card says "Brings live TV." (D-05); CHOOSE is the first page, so its hint ends "Back: leave MotionTV". Measured against R-02 (phase E): within 4 px but for the missing button; "Step 1 of 3" where Android's Header puts it, 1 411 px. | PARTIAL | UT, DJ J-01 | LIM-01, LIM-11 |
| UX-05 | Quick setup SIGN_IN | WS `SignInPage` | three fields, Show the password, Sign in (§1.8) | A-03, A-04, A-05 | `src/app/welcome.ts` | = Android | Android's page: the three fields with their labels, widths and icons, Show the password, Sign in; what was typed is kept while the channels load (tizen-D13). Measured against R-02 (phase E): within 4 px, fields 103 px as Android's. | NOT TESTED | UT, DJ J-01 | LIM-03 (keyboard) |
| UX-06 | Quick setup LINK | WS `LinkPage` | one field, Add the link (§1.8) | R-02 | `src/app/welcome.ts` | = Android | Android's page: Playlist link, the login-link hint, Add the link (tizen-D14). The hint leaves out films and series (D-05). Measured against R-05 (phase E): within 4 px, the Not added card included. | PARTIAL | UT, DJ J-16 | LIM-03, LIM-11 |
| UX-07 | Quick setup Loading | WS | "Loading your channels" + line (§1.8) | R-03 | `src/app/welcome.ts` | = Android | "Loading your channels", Android's line under it, and the load's step with the waiting dots (tizen-D15). Measured against R-03 (phase E): within 4 px. | NOT TESTED | DJ J-16 | — |
| UX-08 | All set + auto-start | WS, PU `rememberAutoStart` | counts, Watch live TV now, TV in 5 s (§1.8) | R-04 | `src/app/welcome.ts` | = Android | the tick, "All set!", the live channels counted, TV in 5 s with its bar, Watch live TV now focused (tizen-D16). No Films and Series tiles or buttons for a login (D-05). Measured against R-04 (phase E): within 4 px. | PARTIAL | UT, DJ J-16 | LIM-11 |
| UX-09 | Not added card | WS, PU `AddStatusCard` | "Not added" + message + "Nothing was changed." | R-05 | `src/app/welcome.ts`, `playlistsUi.ts` | = Android | "Not added", the reason, "Nothing was changed." in the warning colour, in the quick setup and in Settings › Playlists (tizen-D14, tizen-C01) | NOT TESTED | UT, DJ J-16 | — |
| UX-10 | Step header | WS `Header`, `StepDots` | logo, "Step N of 3" | A-01 | `src/app/welcome.ts` | = Android | the logo tile, MotionTV, the three dots joined by lines, "Step N of 3" | NOT TESTED | UT, DJ J-01, J-16 | — |
| UX-11 | No-channels hint | EM `NoChannelsHint` | three states, Open Settings pill (§1.4.6) | R-06 | live `noChannels` | = Android | Android's three states with its words and the Open Settings button; while loading, the title is Tizen's step text and there is no channel count (phase C) | PARTIAL | SC, DJ | — |
| UX-12 | Channel banner | OV `ChannelInfoBanner` | content-width card: number, logo, name 2 lines + badge, category, Now/Next (§1.4.1) | A-06, A-07 | live, `src/app/listView.ts` `banner` | = Android | Android's card: number, logo, name on two lines with its badge, category, Now and Next from the TV guide (tizen-D04); for an account's channel the guide has nothing on now for, from the account's short guide (D-02 b, approved: Android shows none there) | NOT TESTED | UT, DJ UX-20..39 | LIM-06 (guide) |
| UX-13 | Clock card with banner | OV `ClockCard` | top-right, time 60 sp, date 22 sp | A-06 | `src/app/listView.ts` `clockCard` | = Android | top right with the banner: the time and the date (tizen-D04), the exact time checked on the internet, in the TV's zone by its current rules | NOT TESTED | DJ UX-20..39, UT | LIM-18 |
| UX-14 | Banner duration | VM `BANNER_MS` | 4.5 s; 7 s with guide | — | live `BANNER_MS` | = Android | 4.5 s; 7 s once the guide has Now and Next for the channel | NOT TESTED | UT, DJ | LIM-06 |
| UX-15 | Reconnecting screen | `ui/easymode/Reconnecting.kt` | §1.4.4 | R-07 | live, css `rc-*` | = Android | ported (dp × 2) | NOT TESTED | SC, J-13 | — |
| UX-16 | Connection notice | `ui/easymode/StreamNotices.kt` | top-right, four texts | R-08 | live `.corner-notice`, pb | = Android | corner notice exists | NOT TESTED | SC, J-13 | — |
| UX-17 | Number entry overlay | OV `NumberEntryOverlay` | §1.4.2 | R-09 | live `numberOverlay`, css | = Android | "Channel", the digits, logo and name or "No channel N", "OK to watch" (hidden with no channel); no name badge (UX-29) | PARTIAL | SC, J-11, DJ | LIM-05 (keys) |
| UX-18 | Hold-for-Settings ring | OV `HoldForSettingsHint` | from 400 ms, two texts (§1.4.3) | R-10 | live `HoldHint`, index.html `#hold` | = Android | ring from 0.4 s, full at 2 s, both texts, gear accent when full; the waiting dots hidden meanwhile | NOT TESTED | SC, DJ, TV | — |
| UX-19 | Transient message | OV `TransientMessage` | top-centre scrim, 22 sp, 2.5 s | R-11 | live | = Android | top centre, 2.5 s ("No channel N") | NOT TESTED | SC, DJ | — |
| UX-20 | List panel | CL | 844 dp [1688 px], `0xF2080C14` (§1.5.2) | A-08* | css `.mtv-list`, `src/app/textScale.ts` | = Android | 1688 px (844 dp × 2 at 100 %, wider with the text size), `rgba(8,12,20,0.95)` | NOT TESTED | SC, DJ | — |
| UX-21 | List header | CL, CO `SectionTitle` | title 30 sp, count 20 sp, clock 34 sp, badge, connection badge | A-08* | live `header`, css `.mtv-head` | = Android | title 60 px, count 40 px, the list's badge, the clock (the exact time checked on the internet, LIM-18); while the network is lost or slow, the connection badge under the title ("No network connection" with Wi-Fi struck out, "Slow connection" with it faint), the columns moving down to make room and the focused channel kept in sight (tizen-D17) | NOT TESTED | SC, UT, DJ | LIM-04 (font) |
| UX-22 | Rail | CL `RailButton` | Settings · Playlists · Movies · Series (§1.5.2) | A-08 | live `railButtons`, css `.mtv-rail` | = Android for Settings and Playlists | Settings, then Playlists under it when Settings › Playlists lets viewers switch and two or more are saved: 50 dp buttons, 14 dp apart, each named under it, 80 dp × the text size; ▲ ▼ between them, never into the categories; the hint "OK: open  •  ▲ ▼: move  •  ▶: categories  •  Back: exit" with two; no Movies or Series (D-05) | NOT TESTED | SC, UT, DJ | LIM-11 (Movies/Series) |
| UX-23 | Category entries | CL | Favorites, All channels, groups in order; no group only in All (§1.5.3) | A-08 | live `buildCategories`, `src/core/lineup.ts` `lineupOf` | = Android | Favorites, All channels, then the groups in first-appearance order; a channel without a group only in All (phase C) | NOT TESTED | UT, DJ J-12 | — |
| UX-24 | Category row look | CO `CategoryRow` | 250 dp wide, ≈ 47 dp high, 20 sp, focus border | A-08 | css `.mtv-krow` | = Android | 500 px wide, 95 px high, 40 px text, the focus with its 6 px white border | NOT TESTED | SC | LIM-04 |
| UX-25 | Number shown in a row | CO `ChannelRow`, CR* `merge` | the channel's own number | A-08 | live `list`, `src/core/lineup.ts` | = Android | the channel's own number, as `merge` gives it (IPTV-09) | NOT TESTED | UT, DJ | — |
| UX-26 | Channel row, one line | CO `ChannelRow` | ≈ 50 dp [≈ 100 px] high, 22 sp name, 58 dp number | A-08 | css `.mtv-crow`, `src/app/textScale.ts` | = Android | 100 px high, 44 px name, 116 px number | NOT TESTED | SC | LIM-04 |
| UX-27 | Channel row, two lines | CO `ChannelRow` | programme + time left when a guide is loaded and "What is on in the list" is on (≈ 71 dp) | A-07 (banner only) | `src/app/listView.ts` `channelRow` | = Android | the programme on now with its time left and bar, when a guide is loaded and "What is on, in the list" is on (tizen-D01); 142 / 147 / 160 px at 100 / 125 / 150 %, measured against R-19 (phase E). With no guide read, no programme line, as Android: 153 px at 150 %. Difference: in a guide, a row with nothing on keeps the line's 160 px at 150 % (Android 153), so that the list scrolls without measuring each row | NOT TESTED | SC, DJ UX-20..39 | LIM-06 |
| UX-28 | Logos | CO, OV, CM | 44 dp in rows, 64 dp in banner / More | A-07 | `src/app/listView.ts` | = Android | 88 px in rows, 128 px in the banner and More; a logo that does not load is left out | NOT TESTED | SC, DJ | — |
| UX-29 | Badges and shown names | `ui/easymode/ShownNames.kt`, `SharedStart.kt` | quality tag as badge, tidy capitals, shared start trimmed | — | `src/core/names.ts`, `src/core/placeNames.ts` | = Android | quality tags as badges, tidy capitals, the shared start of a category's names trimmed. Country names come from a table generated from the JDK for a fixed set of languages (`tools/placenames`), where Android reads the device's | PARTIAL | UT, DJ | — |
| UX-30 | Favorite star | CO | ★ 22 sp `#FFC53D` | — | live `list`, app.css | = Android | ★ after the name, in the warning colour (phase C) | NOT TESTED | DJ J-12 (tizen-C03) | — |
| UX-31 | Playing channel mark | CO | ▶ 14 sp, row `#1E2A3A` when not focused | A-08 | css `.mtv-mark`, `.mtv-crow.current` | = Android | ▶ 28 px in the accent, the row `#1E2A3A` when not focused | NOT TESTED | SC | — |
| UX-32 | Focus indicator | CO, theme | accent fill + 3 dp [6 px] white outline everywhere | A-08, A-09 | css | = Android | list rows and Settings rows: accent fill and a 6 px (3 dp) white border; the probe's menus are the developer build's | NOT TESTED | SC | — |
| UX-33 | Cut names slide | CO `slidesWhenCut` | focused row marquee | — | `src/app/slide.ts`, `src/app/listView.ts` `channelRow` | = Android | the focused row's name, and its programme on two-line rows, keep their "…" until the row has been rested on for 1 s, then slide at 80 px (40 dp) a second, the beginning coming round 96 px (48 dp) after the end, three times with 2 s between, then rest at the beginning; 48 px (24 dp) fades at the edges, at most a third of the line; text whose first letter is Arabic or Hebrew starts at the right and slides from there; a line that fits stays still; one row at a time (tizen-D19). The fades are painted in the focused row's colour where Android takes the letters away: on the row's plain background they look the same. Measured again when its place changes width, as Android's: with More open, a programme that fits rests whole (phase E) | NOT TESTED | UT, DJ J-07 | — |
| UX-34 | More chip on focused row | CO `MoreKeyHint` | ▶ + info icon | — | `src/app/listView.ts` | = Android | ▶ and the info icon on the focused row | NOT TESTED | SC, DJ | — |
| UX-35 | Hint strip texts | CL | exact strings (§1.5.5) | A-08* | live | = Android | Android's strings for each place the focus can be (channels, More, a search, the categories, the search field, the rail); the line 55 px as Android's, grown to the symbol font's; measured against R-19 and R-12: 0.5–0.8 % narrower (the Roboto versions) | NOT TESTED | SC, DJ | — |
| UX-36 | Empty-category texts | CL | four texts (§1.5.1 J) | — | live `list` | = Android | three of the four: "No favorite channels yet.", "No channels.", "No channel matches “…”." "Looking for “…”…" never shows: the search runs at once, on the one thread | PARTIAL | UT, DJ | — |
| UX-37 | Search field | `ui/easymode/ChannelSearch.kt`, CL | "Find a channel" above the categories | — | live, `src/core/channelSearch.ts` | = Android | "Find a channel" above the categories, typed with the TV's keyboard; found channels by name or number (tizen-D03). A remote has no letter keys, so a letter never starts a search | NOT TESTED | UT, DJ UX-20..39 | LIM-03 |
| UX-38 | More panel | CM | §1.6 | R-12 | live, `src/app/listView.ts` `morePanel` | = Android | the channel's number, logo and name; Now with its bar and times, Next; "OK ▶ Watch"; ▲ ▼ follow the channels without tuning, ◀ closes it (tizen-D02). For an account's channel the guide has nothing on now for, the account's short guide's Now and Next (tizen-D20), "Loading programme information" while it is asked for, else the guide's gap card (D-02 b, approved: Android shows the gap card there) | NOT TESTED | UT, DJ UX-20..39 | LIM-06 |
| UX-39 | More gap cards | CM `guideReadiness` | five texts (§1.6 J) | R-13 | `src/core/moreGuide.ts` | = Android | the five gap cards in Android's words (tizen-D05) | NOT TESTED | UT, DJ UX-39 | LIM-06 |
| UX-40 | Settings menu | AS, `ui/admin/TvSettingsLayout.kt` | "MotionTV Settings", rows + detail panel (§1.9) | A-09 | admin | = Android | "MotionTV Settings" + clock (the TV's 12- or 24-hour time, the exact time checked on the internet, as in the list); Playlists, Channels & favorites, Preferences, Diagnostics, Updates, divider, Back to TV, Exit MotionTV; panel with description, facts and key hint. The Playlists and Preferences descriptions are Android's, cut to what exists (no phone setup; no Even volume, Maximum quality or Match refresh rate). Measured against the render of TvSettingsHome (phase E): rows 100 px, 108 apart, the divider's 50 px, all within 4 px; the panel's facts a line higher with the shorter description. | PARTIAL | UT, DJ J-10, J-15 | LIM-01, LIM-07..09, LIM-18 |
| UX-41 | PIN gate | AS `PinGate` | §1.9 | R-14 | `src/app/settingsPages.ts` `PinGate` | = Android | "Enter settings PIN", the PIN typed as dots, "Incorrect PIN", Unlock and Cancel (tizen-D10). Measured against R-14 (phase E): within 4 px, the field 35 % of the screen as Android's. | NOT TESTED | DJ J-15 | — |
| UX-42 | Playlists section | PU `PlaylistsSection` | tiles, saved playlists, status cards (§1.9.1) | R-15 | `src/app/playlistsUi.ts`, `playlistFlows.ts` | = Android | Android's section (phase C): Welcome/Playlists, the A link and A login tiles, the demo button, the add status cards, Added with TV starting in 5 s, saved playlist rows with IN USE, account line and Use this playlist, the Switched card. Differences: no phone tile (LIM-01), no local file (LIM-10), the login tile says "Live TV" and has no Films/Series chips (D-05), no BothHint, no appear-delay on the progress line, the link field's label without "or file path". Measured against R-15 (phase E): within 4 px where the two have the same parts. | PARTIAL | UT, DJ J-16 (tizen-C01, C02, C06, C07) | LIM-01 (phone tile) |
| UX-43 | Channels & favorites | AS `ChannelsSection` | toggle + list, OK toggles ★ | R-16 | `src/app/settingsPages.ts` `ChannelsPage` | = Android | Show only favorite channels, its line, then the channels; OK adds or removes a ★ (tizen-D06). Measured against R-16 (phase E): within 4 px, with ChannelRow's 64 dp number column. | NOT TESTED | DJ J-15 | — |
| UX-44 | Preferences | AS `TvPreferences` | 11 items in order (§1.9.5) | R-17 | `src/app/settingsPages.ts` `PreferencesPage` | = Android, blocked items marked (SET-*) | Android's list and panel: Text size on TV, What is on in the list, Tidy capitals, Start with the TV (guidance, D-04), Opens on with its channel page, Playlist refresh, Player name, Settings PIN (tizen-D07, D09). Left out: Even volume, Maximum quality, Match refresh rate. Measured against R-17 (phase E): rows, panel, options, the wrapped preview and the start channel page within 4 px; the rows under the two left out are 2 rows higher. | PARTIAL | DJ J-15 | LIM-07..09, LIM-16 |
| UX-45 | Diagnostics section | AS `DiagnosticsSection` | viewer-level facts, Check this channel | R-18 | `src/app/settingsPages.ts` `DiagnosticsPage` | = Android | Check this channel; version, channel, reachability, decoding, resolution, frame rate, codecs, bitrate, start times, playback state; the history (tizen-D11). The figures are the last tune's, as Settings stops the stream. Left out: sound decoder and output, bandwidth, buffered, dropped frames, buffering events, recoveries, typical times, volume levelling. Measured against R-18 (phase E): within 4 px for the rows both have; 18 sp figures as Android's; the title scrolls with the history; opens on Check this channel. | PARTIAL | DJ J-15 | — |
| UX-46 | Updates section | AS `UpdatesSection` | "Google Play" | A-09 | admin `updates` | Samsung store wording | "This MotionTV" and the version; Samsung Apps wording (D-06); no button to open the store page. Measured against the render of UpdatesSection (phase E): within 4 px. | PARTIAL | SC, DJ | LIM-12 |
| UX-47 | Playlists chooser | `ui/easymode/PlaylistChooser.kt` | §1.9.6 | — | live `chooser`, css `.mtv-chooser` | = Android, live TV only (D-05) | over the picture (scrim 0xCC000000), a panel at most 620 dp wide: "Playlists" 28 sp, "Choose what to watch." 20 sp, each saved playlist by its name (22 sp, bold for the one watched) with what it brings, "Watching now" or "Loading…" at its right, the focused one in the accent with the 3 dp white outline, the one watched outlined in the accent; a failure in the warning colour; "OK: watch  •  Back: close"; the focus on the one watched; scrolls to keep the focus in sight. What it brings is "Live TV" for every playlist (Android: "Live TV, films and series" for a login, D-05) (tizen-D18) | NOT TESTED | UT, DJ | LIM-11 |
| UX-48 | Text size on TV | `ui/theme` `ScaledText` | 100 / 125 / 150 % of every Easy Mode sp; list widths grow | — | `src/app/textScale.ts`, `screen.ts` | = Android | 100 / 125 / 150 % of the list's, the banner's and the start-up screen's text, through Compose's non-linear font scale tables as Android's (at 125 %: 49 px names, 147 px two-line rows; at 150 %: 54 px, 160 px), with Android's widths growing (tizen-D08, E02, measured against R-19 at 125 and 150 %) | NOT TESTED | DJ J-15, SC | — |
| UX-49 | Colours | `ui/theme/Theme.kt` | tokens §1.14 | all | css | = Android | accent, muted and panel colours as Android's, measured within 2 levels (phase E): the focused fill #29b0db against #29b0da with Material's focused state layer (black at 10 %), the panel over white #151820 against #14181f | NOT TESTED | SC | — |
| UX-50 | Typeface | system Roboto | Roboto | all | css `font-family`, `app/fonts` | metrics as close as possible | Roboto 3.015 bundled (D-03), and the nine symbols Android draws from Noto Sans Symbols; measured against the JVM renders (Roboto 2.138 there): texts within 4 px, the hint strip 0.5–0.8 % narrower | NOT TESTED | SC | LIM-04 |
| UX-51 | Overscan margins | CO `overscan` | 48 × 27 dp [96 × 54 px] | all | css | = Android | 96 px left measured; title top 52 px | NOT TESTED | SC | — |
| UX-52 | Viewer sees no probe text | — | no engineering text on viewer screens | — | flavour, `tools/bundle.js` | = Android | viewer build: no probe screen, no codec or start time in the banner, no sound check (tests/builds.test.js) | NOT TESTED | UT, DJ, TV | — |

\* `A-08` is from an older Android build than the baseline (panel 774 dp, hint without "▶: more"): it
shows the look, not the current geometry or words. Recapture R-19 replaces it.

### NAV — remote control and transitions

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| NAV-01 | ▲ / CH+ on the picture | MA `zap`, VM `step` | next channel, wraps | — | live `key`, `src/core/steps.ts` | = Android | same | NOT TESTED | J-11, SM | — |
| NAV-02 | ▼ / CH− on the picture | MA, VM | previous channel, wraps | — | live | = Android | same | NOT TESTED | J-11 | — |
| NAV-03 | Quick run | `ui/ChannelSteps.kt` | 400 ms run, last tuned after 700 ms, banner each step | — | `src/core/steps.ts` | = Android | ported, unit tested; OK or Back during a run ends it on the channel shown before the list opens; a digit calls it off (the number typed is tuned); a run ending on the channel its first step opened leaves it playing; nothing is handed over while the app is hidden | NOT TESTED | J-11, UT | — |
| NAV-04 | Held zap pace | `ui/ChannelSteps.kt` `HeldZapPace` | 2 / 4 / 6 s, 500 / 200 / 100 ms, brief banner | — | `src/core/steps.ts` | = Android | ported; no brief banner variant | PARTIAL | J-11, TV | — |
| NAV-05 | Arrow repeats wait for a frame | `ui/components/HeldArrowGate.kt` | repeats dropped until drawn | — | screen `dispatch` | = Android | HeldArrowGate ported: a held arrow's repeat is dropped until the step before has been painted; fresh presses always pass | NOT TESTED | UT, TV | — |
| NAV-06 | ◀ on the picture | MA (`LEFT_TO_LAST_CHANNEL` false) | banner only | — | live | = Android | same | NOT TESTED | J-07 | — |
| NAV-07 | ▶ / Info on the picture | MA | toggle banner | — | live | = Android | ▶, Info and Guide toggle the banner, over the picture only | NOT TESTED | UT, DJ | — |
| NAV-08 | Guide key | MA | toggle banner | — | keys, live | = Android | registered where the TV offers it; toggles the banner | NOT TESTED | UT, DJ, TV | LIM-05 |
| NAV-09 | OK tap on the picture | MA, VM | open list (§1.4.5 order) | — | live `okReleased` | = Android | same order | NOT TESTED | J-08 | — |
| NAV-10 | OK hold 2 s | MA `HOLD_FOR_SETTINGS_MS` | Settings (after PIN) | R-10 | live | = Android | on letting go after 2 s: Settings; ring from 0.4 s; release taken from the repeats stopping if no key-up comes; with no repeats, from 700 ms only until the TV has sent a key-up, then on the key-up however long OK is held (a press whose key-up is lost is forgotten after 10 s); the same for OK held in the list | NOT TESTED | UT, DJ, TV | — |
| NAV-11 | OK on reconnecting screen | MA, `NotOnWayOut.kt` | way-out channel, else retry | R-07 | live | = Android | ported | NOT TESTED | J-13 | — |
| NAV-12 | OK with no channels | MA | Settings | R-06 | live | = Android | Settings (on Playlists while there is none) | NOT TESTED | UT, DJ | — |
| NAV-13 | Back on the picture | EM `BackHandler` | list; nothing when there are no channels | — | live | = Android | the list; with no channels nothing (developer build: the probe home) | NOT TESTED | UT, DJ | LIM-13 |
| NAV-14 | Back in the list | EM, CL | leave MotionTV at once | — | live `listKey` | = Android | same | NOT TESTED | J-10, J-14 | — |
| NAV-15 | Back with More open | EM | close More first | — | live | = Android | Back closes More first | NOT TESTED | CR (the journey closes More with ◀) | — |
| NAV-16 | Back with search text | CL | clear the search first | — | live | = Android | Back clears the search first | NOT TESTED | CR, DJ | — |
| NAV-17 | CH± in the list | MA (overlay ignored) | zap; list closes | — | live | = Android | CH± change the channel and close the list | NOT TESTED | UT, DJ | — |
| NAV-18 | Digits | MA `onDigit` | number entry (§1.4.2) | R-09 | keys, live | = Android | registered where the remote has them; number entry: 4 digits, 2.5 s after the last, OK at once, Back closes, "No channel N" | NOT TESTED | UT, DJ, TV | LIM-05 |
| NAV-19 | PRE-CH (last channel) | MA | previous channel, or banner | — | keys, live | = Android | PreviousChannel registered where offered; the channel watched before, and back; with none, the banner. After a quick run, the channel watched before the run, not one the run went past | NOT TESTED | UT, DJ, TV | LIM-05 |
| NAV-20 | Menu / Settings key | MA | Settings | — | keys, live | = Android where the TV gives the key | Menu registered when getSupportedKeys offers it, then opens Settings; whether Samsung TVs offer it is unknown | NOT TESTED | TV | LIM-05 |
| NAV-21 | Media next / previous | MA | CH+ / CH− | — | keys | = Android | MediaTrackNext / MediaTrackPrevious registered as CH+ / CH− | NOT TESTED | UT, TV | LIM-05 |
| NAV-22 | Volume, Mute, Home, Exit | MA | never taken | — | keys | = Android | never registered | NOT TESTED | TV | — |
| NAV-23 | Quick setup Back | WS | §1.8 table | — | `src/app/welcome.ts` | = Android | SIGN_IN and LINK go back to CHOOSE; Loading waits; All set starts TV; on CHOOSE, the first page here, Back leaves MotionTV (Android goes back to START, LIM-01) | PARTIAL | UT, DJ J-01 | LIM-01 |
| NAV-24 | Settings Back | AS | §1.9 G (section → menu → TV) | — | admin | = Android | a part → the menu, focus on its line → TV | NOT TESTED | UT, J-10, DJ | — |
| NAV-25 | Back to TV / Exit MotionTV rows | AS | menu rows | A-09 | admin | = Android | Back to TV and Exit MotionTV rows, no dialog; Exit's text leaves out starting with the TV (D-04) | NOT TESTED | UT, DJ | — |
| NAV-26 | Leaving Settings | VM `exitAdmin` | TV (retune) or quick setup | — | shell | = Android | TV, the channel tuned again; with still no playlist and no channels, the quick setup | NOT TESTED | UT, DJ J-01 | — |
| NAV-27 | TV standby closes Settings | VM `closeSettingsForStandby` | Settings / setup closed if channels exist | — | — | = Android | none | NOT IMPLEMENTED | TV | LIM-14 |
| NAV-28 | Home and return | MA `onStop`, VM `onOpenedAgain` | stop, retune on return | — | main `visibilitychange` | = Android | stop when hidden, resume when shown | NOT TESTED | J-14, TV | — |
| NAV-29 | Returning viewer lands on TV | VM `start` | TV on the start channel, no key | — | main, shell | = Android | start-up screen, then the picture on the last channel, with no key | NOT TESTED | J-04, DJ | — |
| NAV-30 | Rail Playlists | CL | opens the chooser | — | live `openPlaylists`, `chooserKey` | = Android | ▼ to Playlists on the rail, OK: the list closes and Playlists opens; ▲ ▼ move (no wrap), OK watches the focused one (the one watched: closes), Back closes to the picture; CH±, the digits, PRE-CH, Info and Menu keep their meaning | NOT TESTED | UT, DJ | — |

### FOCUS — focus behaviour

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| FOCUS-01 | Focus never tunes | CL | only OK tunes | — | live | = Android | same; the smoke test checks it | NOT TESTED | J-06, SM | — |
| FOCUS-02 | List opens on | CL `browseStartKey` | Favorites (only-favorites on), else the playing channel's group, else All; focus on the playing channel | A-08 | live `openList` | = Android | Favorites in favorites-only mode when it has channels, else the playing channel's group, else All channels; focus on the playing channel | NOT TESTED | UT, DJ J-08 | — |
| FOCUS-03 | Category preview delay | CL `PREVIEW_DELAY_MS` | channels follow the focused category after 140 ms | — | live | = Android | 140 ms; the header names the shown category | NOT TESTED | UT, DJ | — |
| FOCUS-04 | Back into channels | CL `ListPlace` | last focused channel of that list, else playing, else first | — | live | = Android | the channel last focused in that category while the list is open, else the playing channel, else the first | NOT TESTED | UT, DJ | — |
| FOCUS-05 | Back into categories | CL | the shown category, scrolled into view | — | live | = Android | the shown category | NOT TESTED | J-05 | — |
| FOCUS-06 | ◀ into the rail | CL | fresh press only | — | live | = Android | fresh press only | NOT TESTED | UT | — |
| FOCUS-07 | ▲ ▼ at the ends of a column | CL (LazyColumn) | stop, no wrap | — | live | = Android | stop | NOT TESTED | J-05 | — |
| FOCUS-08 | Scrolling window | CL `InstantScroll` | no animation; keeps the focused row in view | A-08 | live, `src/app/textScale.ts` | = Android | rows of Android's heights, scrolled as little as keeps the focused row in sight; no animation | NOT TESTED | SC, TV | — |
| FOCUS-09 | OK on the playing channel | VM `selectChannel` | list closes, banner, no retune | — | live | = Android | same | NOT TESTED | J-08 | — |
| FOCUS-10 | Hold OK on a channel | CL, CO `RemoteOk` | toggle favorite; removing in Favorites moves focus to the neighbour | — | live `channelOk`, `toggleFavorite` | = Android | OK held 500 ms toggles the favorite on letting go; removing one in Favorites keeps focus on the neighbour (not yet checked by a test), or goes to the categories when none is left | NOT TESTED | UT, DJ J-12 | — |
| FOCUS-11 | ▶ on a channel → More | CL | More follows the focused channel, takes no focus | R-12 | live | = Android | More opens beside the channels and follows the focused channel; it takes no focus | NOT TESTED | UT, DJ UX-20..39 | — |
| FOCUS-12 | ▲ on the first category → search | CL | search field | — | live | = Android | the search field | NOT TESTED | DJ J-12 | — |
| FOCUS-13 | Quick setup first focus | WS | per page (§1.8) | A-01..05 | `src/app/welcome.ts` | = Android | CHOOSE: the sign-in card; SIGN_IN and LINK: the first field, or the button after a try that was not added; All set: Watch live TV now | NOT TESTED | UT, DJ J-01, J-16 | — |
| FOCUS-14 | Settings focus return | AS `menuKey` | the section's own row | — | admin | = Android | Back from a part focuses its menu line; Settings opens on the first line | NOT TESTED | UT, DJ | — |
| FOCUS-15 | Watch-now focus and countdown | PU `WatchButton` | moving off stops auto-start | R-04 | `src/app/playlistsUi.ts`, `welcome.ts` | = Android | Watch now has the focus and TV starts in 5 s; moving off it stops the count (phase C) | NOT TESTED | UT, DJ J-16 | — |

### PLAY — playback experience

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| PLAY-01 | Start channel | `ui/StartChannel.kt` | chosen (Opens on) › the playlist's last › first | — | live, `src/core/startChannel.ts` | = Android | the chosen channel (Opens on), else the playlist's last, else its first, within the lineup (ported with Android's tests). A return to the app counts as opening (LIM-17) | NOT TESTED | UT, DJ J-14, J-15 | LIM-17 |
| PLAY-02 | Last channel saved | VM `saveLastChannel` | 3 s after a tune, per playlist | — | live | = Android | 3 s after a tune, per playlist | NOT TESTED | DJ J-14 | — |
| PLAY-03 | Banner after a tune | VM `showBanner` | 4.5 s | A-06 | live | = Android | 4.5 s | NOT TESTED | J-07 | — |
| PLAY-04 | Busy dots | `StreamNotices.kt` `BUSY_GRACE_MS` | only after 1.5 s of starting or stalling | — | live `after` | = Android | 1.5 s grace counted per channel for starting and catching up; a retry's words at once | NOT TESTED | CR, TV | — |
| PLAY-05 | Retry and recovery | `playback/RecoveryPolicy.kt` | values in PRODUCTION-READINESS | — | `src/core/recovery.ts` | = Android | ported, unit tested | NOT TESTED | J-13, TV | — |
| PLAY-06 | Way out of a channel that is not on | `NotOnWayOut.kt` | other version, else previous channel | R-07 | `src/core/channelVersions.ts`, ui | = Android | ported | NOT TESTED | J-13 | — |
| PLAY-07 | Retune on return | VM `onOpenedAgain` | yes | — | main | = Android | yes | NOT TESTED | J-14, TV | — |
| PLAY-08 | Preload of the next channel | — (Android has none) | — | — | pb, set `preloadNext` | optional, invisible, never on focus, single-player fallback (spec §9) | on by default, while zapping only | NOT TESTED | TV, SM | — |
| PLAY-09 | Maximum quality | VM, `playback/PlayerFactory.kt` | Auto / 720p / 1080p cap | — | — | = Android if AVPlay can cap | none | NOT IMPLEMENTED | TV | LIM-07 |
| PLAY-10 | Even volume | `playback/EvenVolumeAudioProcessor.kt` | loudness levelled, on by default | — | — | — | none | PLATFORM BLOCKED | TV | LIM-08 |
| PLAY-11 | Match refresh rate | `playback/FrameRateController.kt` | off by default in MotionTV | — | — | — | none | PLATFORM BLOCKED | TV | LIM-09 |
| PLAY-12 | Player name (User-Agent) | SR `userAgent` | "" = MotionTV's own | — | set `userAgent`, Preferences | = Android | Preferences › Player name; "Use MotionTV's own" puts back `MotionTV/1.0` | NOT TESTED | CR, TV | — |
| PLAY-13 | Paused by the system | MA, `FluxPlayerController` | OK resumes; "Paused" notice | — | — | equivalent if Tizen pauses | none | NOT IMPLEMENTED | TV | LIM-15 |

### IPTV — sources

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| IPTV-01 | Several saved playlists | SR `SavedPlaylist` | list, one in use | R-15 | `src/app/playlists.ts` | = Android | saved playlists, one in use; the probe's single provider moved in once (phase C) | NOT TESTED | UT, DJ J-16 | — |
| IPTV-02 | Xtream form and its words | VM `signInFormProblem` | four texts (§1.9.2) | A-03..05 | `src/app/words.ts` `signInFormProblem`, playlistsUi | = Android | Android's four texts; the password typed as dots, with "Show the password" | NOT TESTED | UT, DJ J-02 (tizen-C04) | — |
| IPTV-03 | Xtream sign-in | `data/xtream/XtreamClient.kt`, `XtreamLogin.kt` | player_api, account facts | — | src, `src/core/xtream.ts` | = Android | ported | NOT TESTED | J-03, TV | — |
| IPTV-04 | Xtream lineup | `data/remote/PlaylistFetcher.kt` | live categories + streams, get.php fallback | — | src | = Android | same paths | NOT TESTED | J-03, TV | — |
| IPTV-05 | Add: saved only once it loads | VM `addPlaylist`, `addSignIn` | Checking → Added / Already saved / Not added | R-05 | `playlistFlows.ts` `addLink`, `addSignIn` | = Android | Checking… → Added / Already saved / Not added; saved only once it loads | NOT TESTED | UT, DJ J-02, J-16 | — |
| IPTV-06 | Already saved | VM | "This playlist is saved already, as “name”." | — | `playlistFlows.ts` | = Android | as Android | NOT TESTED | UT, DJ J-16 | — |
| IPTV-07 | Playlist name | VM `defaultName` | host without www, "(2)", "My Playlist" | — | `playlists.ts` `defaultName` | = Android | as Android | NOT TESTED | UT, DJ J-16 | — |
| IPTV-08 | Load problem words | VM `describeProblem` | §1.9.3 | R-05 | `src/app/words.ts` `describeProblem` | = Android | Android's words, in the add status and on the playlist page; TV keeps trying (IPTV-13) | NOT TESTED | UT, DJ J-16 | — |
| IPTV-09 | Channel numbers | CR* `merge` | tvg-chno, else kept across refreshes, else after the last | A-08 | `src/core/lineup.ts` `merge` | = Android | tvg-chno, else kept across refreshes, else after the last; renumbered when mostly new | NOT TESTED | UT | — |
| IPTV-10 | Channel identity, duplicates | CR* `stableId` | id:tvg-id or name + address hash; duplicates dropped | — | `src/core/lineup.ts` `stableId`, `src/core/sha1.ts` | = Android | id:tvg-id, or the SHA-1 of name and address; duplicates dropped; a moved server recognized | NOT TESTED | UT | — |
| IPTV-11 | Group order and "no group" | CL | first appearance; no group only in All | A-08 | `src/core/lineup.ts` `groupsOf` | = Android | first appearance; no group only in All | NOT TESTED | UT | — |
| IPTV-12 | Cached lineup and refresh | CR*, `data/cache/PlaylistCache.kt`, `work/` | cache; refresh every 6 / 12 / 24 h (12 default) | — | `src/app/channelCache.ts`, src | = Android | IndexedDB cache per playlist; refreshed in the background once older than the interval chosen in Preferences (6 / 12 / 24 h, 12 by default), after a random 5–20 s wait | NOT TESTED | UT, DJ J-14 | — |
| IPTV-13 | First load wait and retry | VM `start`, `recoverFirstLoad` | up to 20 s on Starting; retry 15 s doubling to 15 min and on network return | R-06 | starting, live | = Android | 20 s first-load wait on the start-up screen; then "Can't load the channels", tried again after 15 s doubling to 15 min, and 3 s after the gateway is back | NOT TESTED | UT, TV | — |
| IPTV-14 | TV guide (XMLTV) | `data/guide/GuideRepository.kt`, `XmltvParser.kt` | from `url-tvg` etc., xmltv.php, or a set link; cached | A-07 | `src/core/xmltv.ts`, `src/core/inflate.ts`, `src/app/guide.ts` | = Android | per D-02: the set link, else the guides the playlist names (three at most), an account's xmltv.php; streamed (fetch), unpacked when gzipped and read in 15 ms slices, keeping the playlist's channels from 3 h ago to 36 h ahead; first look 20 s after a channel plays, then hourly, 12 h at most; Android's problem texts. Differences: no saved guide (after a restart the banner waits for the first download), no User-Agent on the request, a page whose first element is not <tv> counts as no guide. For an account's channel the guide has nothing on now for, the banner and More take the account's short guide (get_short_epg, `src/app/shortGuide.ts`, D-02 b, tizen-D20): asked once the channel is rested on for 0.5 s, one at a time, kept 30 min, never for the list's rows; an approved addition, as Android has no such fallback. Measured on desktop only: a 347 MB guide (14.6 MB gzipped) read in 6.0 s, 80 000 programmes kept in 7 MB | PARTIAL | UT, DJ (tizen-C08), TV | LIM-06 |
| IPTV-15 | Phone setup | `setup/PhoneSetupServer.kt` | local web server, QR, code | A-01 | — | = Android | none | PLATFORM BLOCKED | TV | LIM-01 |
| IPTV-16 | Demo playlist | `play/demo-playlist.m3u` | "No provider yet", "Use sample test playlist" | A-02 | playlistsUi, welcome | = Android | "No provider yet" card in the quick setup; "No provider yet? Try the demo channels" in Settings; "Use sample test playlist" on A link | NOT TESTED | DJ | — |
| IPTV-17 | Manage a playlist | AS `PLAYLIST`, `ui/Accounts.kt` | use, refresh, rename, guide link, edit link / sign-in, check account, delete | — | `playlistsUi.ts` playlist page, `playlistFlows.ts` | = Android | Use this playlist / Refresh now, Rename, Change link / Change sign-in, Programme guide, Delete (press twice); the account line from the last sign-in; no live account check on opening the page | PARTIAL | UT, DJ J-16 | — |
| IPTV-18 | Viewer switching | VM `watchPlaylist` | chooser on the rail | — | `playlistFlows.ts` `watchPlaylist`, `playlistsUi.ts` | = Android | Settings › Playlists › "Let viewers switch playlists" (two or more saved, off until chosen, 70 % wide) with Android's words for on and off, after the switched card; in the chooser the playlist is loaded first, "Loading…" on its row, OK again ignored; once loaded TV goes on with that playlist's own last channel and says "Now watching “…”"; one that cannot be loaded is said in the panel ("“…” could not be loaded just now. Still watching “…”."), or over the picture once closed, and TV stays as it was | NOT TESTED | UT, DJ | — |
| IPTV-19 | Credentials kept private | `util/`, `data/cache/DiagnosticsStore.kt` | never in logs or exports; password masked, "Show the password" | A-03 | `src/core/redact.ts`, set `setSecrets` | = Android | redaction in records and exports; the password typed as dots, with Show the password; no link or password in Diagnostics' history | NOT TESTED | UT, CR | — |
| IPTV-20 | Local playlist file | AS "Source is a local file" | file path | — | — | where the TV allows | — | NOT IMPLEMENTED | TV | LIM-10 |

### SET — settings and persistence

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| SET-01 | Store | SR (DataStore) | `flux_settings`, per-playlist records (§1.13) | — | `playlists.ts` (localStorage `motiontv.playlists`), set | same model, Tizen storage | Android's per-playlist record; the probe's record moved in once | NOT TESTED | UT, DJ J-14 | — |
| SET-02 | Favorites | SR `favorites` per playlist | by stable id | — | `playlists.ts` `toggleFavorite` | = Android | per playlist, by stable id | NOT TESTED | UT, DJ J-12 | — |
| SET-03 | Show only favorite channels | SR `favoritesOnly` | zapping and list use Favorites | — | `playlists.ts`, `src/core/startChannel.ts` | = Android | Channels & favorites › Show only favorite channels: the list, CH± and the numbers within the favorites, or all while none is marked | NOT TESTED | UT, DJ J-15 | — |
| SET-04 | Settings PIN | SR `adminPin` | gate before Settings; quick setup does not fit | — | `playlists.ts`, `settingsPages.ts` | = Android | Preferences › Settings PIN; the gate before Settings; with a PIN, a first start opens Settings instead of the quick setup | NOT TESTED | UT, DJ J-15 | — |
| SET-05 | Text size on TV | SR `textSizePercent` | 100 | — | `playlists.ts` `textSizePercent` | = Android | 100 by default; Normal / Large / Extra large | NOT TESTED | J-15 | — |
| SET-06 | What is on in the list | SR `programmeInList` | true | — | `playlists.ts` `programmeInList` | = Android | on by default | NOT TESTED | J-15 | LIM-06 |
| SET-07 | Tidy capitals | SR `tidyNames` | true | — | `playlists.ts` `tidyNames` | = Android | on by default | NOT TESTED | J-15 | — |
| SET-08 | Even volume | SR `evenVolume` | true | — | — | — | — | PLATFORM BLOCKED | TV | LIM-08 |
| SET-09 | Maximum quality | SR `maxVideoHeight` | Auto | — | — | = Android | — | NOT IMPLEMENTED | J-15 | LIM-07 |
| SET-10 | Match refresh rate | SR `frameRateMatching` | false | — | — | — | — | PLATFORM BLOCKED | TV | LIM-09 |
| SET-11 | Start with the TV | SR `startOnBoot`, `BootReceiver.kt` | true | — | — | — | a line of guidance in Preferences: the TV's own Autorun Last App setting, MotionTV on screen at power-off, and that many TVs reopen only store apps that way (D-04, tizen-D09-start-with-tv) | PLATFORM BLOCKED | DJ J-15; TV | LIM-16 |
| SET-12 | When MotionTV opens | SR `openOnChosenChannel`, `startChannelStableId` | last channel | — | `playlists.ts`, `settingsPages.ts` `StartChannelPage` | = Android | Last channel, or A chosen channel with its page (0–9 to a number); the last channel by default | NOT TESTED | UT, DJ J-15 | LIM-17 |
| SET-13 | Playlist refresh | SR `refreshIntervalHours` | 12 h | — | `playlists.ts` `refreshIntervalHours`, `sources.ts` | = Android | Every 6 / 12 / 24 hours; 12 by default | NOT TESTED | J-15 | — |
| SET-14 | Player name | SR `userAgent` | "" | — | set `userAgent`, Preferences | = Android | Preferences › Player name, MotionTV's own by default | NOT TESTED | J-15 | — |
| SET-15 | Unreadable settings | SR | empty settings → Settings opens | — | set (`catch` → defaults) | = Android | defaults → the quick setup (no playlist, no PIN) | NOT TESTED | UT | — |
| SET-16 | Developer settings apart | — | (Android: Diagnostics only) | — | flavour, devmain | lab, reference stream, buffer, preload, calibration in a separate developer interface (spec §10) | the probe's settings (lab, buffering, calibration, preloading) in the developer build's Setup only; viewer Settings has none | NOT TESTED | UT | — |
| SET-17 | Everything restored on relaunch | SR, VM `start` | playlist, channel, favorites, preferences | — | set, `playlists.ts`, `channelCache.ts` | = Android | playlists, the one in use, its last channel, favorites, lineup and the Preferences | NOT TESTED | DJ J-14, J-15 | — |

## 2.3 Remote-control behaviour matrix (Android vs Tizen, after phase D)

| Key (Tizen name / code) | Context | Android | Tizen (viewer build) | Status |
|---|---|---|---|---|
| ArrowUp 38 / ArrowDown 40 | picture | zap ±1 (paced) | zap ±1 (paced); repeats wait for the frame | NOT TESTED |
| ArrowUp / ArrowDown | list | move focus | move focus; repeats wait for the frame | NOT TESTED |
| ArrowLeft 37 | picture | banner | banner | NOT TESTED |
| ArrowLeft | list channels / categories | More close · categories / rail (fresh press) | More close (that press goes no further) · categories / rail (fresh press) | NOT TESTED |
| ArrowRight 39 | picture | toggle banner | toggle banner | NOT TESTED |
| ArrowRight | list channels | open More | open More (a fresh press) | NOT TESTED |
| Enter 13 tap | picture | list (§1.4.5) | list (same order) | NOT TESTED |
| Enter hold 2 s | picture | Settings + ring | Settings on letting go + ring | NOT TESTED |
| Enter hold | list channel | favorite | favorite, with the ring and the notice | NOT TESTED |
| Enter | number entry | watch the number | watch the number | NOT TESTED |
| Return 10009 | picture | list / nothing | list / nothing | NOT TESTED |
| Return | list | close More · clear search · leave | close More · clear search · leave | NOT TESTED |
| Return | quick setup | back a page; on START, leave MotionTV; on All set, watch | back a page; on CHOOSE (the first page on Tizen), leave MotionTV; on All set, watch | PARTIAL (LIM-01: no START) |
| Return | number entry | close it | close it | NOT TESTED |
| ChannelUp 427 / ChannelDown 428 | picture | zap | zap | NOT TESTED |
| ChannelUp / ChannelDown | list, number entry | zap, close it | zap, close it | NOT TESTED |
| 0–9 (48–57) | picture / list | number entry | number entry (where the remote has digits) | NOT TESTED (LIM-05) |
| PreviousChannel | any | previous channel, else banner | previous channel, else banner | NOT TESTED (LIM-05) |
| Info 457 / Guide | picture | toggle banner | toggle banner | NOT TESTED |
| Info / Guide | list, number entry | nothing | nothing | NOT TESTED |
| Menu | any | Settings | Settings, where the TV offers the key | NOT TESTED (LIM-05) |
| MediaTrackNext / Previous | any | CH+ / CH− | CH+ / CH− | NOT TESTED (LIM-05) |
| ColorF2Yellow 405 | picture | — (no meaning on Android) | nothing (the sound check is the developer build's) | NOT TESTED |
| Volume, Mute, Home, Exit | any | system | system | NOT TESTED |

"NOT TESTED" here: the code does what Android does, a desktop journey (`npm run journeys`, mock
remote) passes where one exists, and the key has not yet been pressed on a Samsung TV. 23 of the 24
key/context pairs are NOT TESTED; 1 is PARTIAL (Back on the quick setup's first page, which is CHOOSE
while START is missing, LIM-01).

## 2.4 Counts

| Group | Rows | NOT TESTED | PARTIAL | DIFFERENT | NOT IMPLEMENTED | PLATFORM BLOCKED |
|---|---|---|---|---|---|---|
| UX | 52 | 38 | 13 | 0 | 0 | 1 |
| NAV | 30 | 27 | 2 | 0 | 1 | 0 |
| FOCUS | 15 | 15 | 0 | 0 | 0 | 0 |
| PLAY | 13 | 9 | 0 | 0 | 2 | 2 |
| IPTV | 20 | 16 | 2 | 0 | 1 | 1 |
| SET | 17 | 13 | 0 | 0 | 1 | 3 |
| **All** | **147** | **118** | **17** | **0** | **5** | **7** |

Counted from the tables above by script (`python3` over the rows' ninth column), not by hand.
Phase A's baseline was 25 / 22 / 30 / 62 / 8; after phase B, 51 / 25 / 13 / 51 / 7; after phase C,
66 / 28 / 5 / 41 / 7; after phase D, 111 / 19 / 1 / 9 / 7; with the Playlists chooser, 115 / 18 / 1 / 6 / 7; with the sliding names (UX-33), 116 / 18 / 1 / 5 / 7; after phase E (UX-49 colours and UX-50 typeface measured), 118 / 17 / 0 / 5 / 7.

IDENTICAL: 0 of 147. No journey has been run on a Samsung TV yet; the desktop journeys (DJ) show
the web layer's behaviour with a mock AVPlay and remote, which the status rules do not count as
parity evidence (§2.0, spec §17.9 and §17.10).
