# 2. Android → Tizen UX parity matrix

Baseline: Android FluxTV `69d97c83` (MotionTV `play` build, TV layout) against MotionTV-TizenOS
`1a10f53`. Behaviour references point into [01-ANDROID-UX-REFERENCE.md](01-ANDROID-UX-REFERENCE.md)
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
(`npm run smoke`, mock AVPlay).

Abbreviations in the Android source column: `MA` `MainActivity.kt`, `VM` `ui/AppViewModel.kt`,
`EM` `ui/easymode/EasyModeScreen.kt`, `CL` `ui/easymode/ChannelListOverlay.kt`, `CM`
`ui/easymode/ChannelMore.kt` + `MoreGuide.kt`, `OV` `ui/easymode/Overlays.kt`, `CO`
`ui/components/Components.kt`, `WS` `ui/welcome/WelcomeScreen.kt`, `AS` `ui/admin/AdminScreen.kt`,
`PU` `ui/admin/PlaylistsUi.kt`, `SR` `data/settings/SettingsRepository.kt`, `CR*` 
`data/repository/ChannelRepository.kt`. Tizen: `ui` `src/app/ui.ts`, `css` `app/css/app.css`, `pb`
`src/app/playback.ts`, `src` `src/app/sources.ts`, `set` `src/app/settings.ts`, `keys`
`src/platform/keys.ts`, `main` `src/app/main.ts`.

## 2.1 Screen hierarchy comparison

| Android (MotionTV TV) | Tizen today | Status |
|---|---|---|
| STARTING → EASY on the start channel (returning viewer) | "MotionTV Probe" home menu → *Watch TV* → picture | DIFFERENT (an extra screen and an extra OK) |
| STARTING → WELCOME quick setup (first launch) | Probe home; provider typed in the probe's Setup | DIFFERENT |
| WELCOME: START · CHOOSE · SIGN_IN · LINK · Loading · All set | none | NOT IMPLEMENTED (START: PLATFORM BLOCKED, LIM-01) |
| EASY picture with banner, clock card, notices, reconnecting | Watch: picture, banner, notices, reconnecting | PARTIAL |
| EASY › CHANNEL_LIST (rail, search, categories, channels, More) | Watch list (rail with Settings, categories, channels) | PARTIAL |
| EASY › NUMBER_ENTRY | none | NOT IMPLEMENTED |
| EASY › PLAYLISTS chooser | none | NOT IMPLEMENTED |
| ADMIN: PIN gate, MotionTV Settings menu and its 10 sections | probe *Setup* (one flat list mixing provider and probe settings) | DIFFERENT |
| — | probe *Phase 0/1 tests*, *Results and export*, *Device inventory*, *Diagnostic log* | Tizen only: belongs to a separate developer interface (spec §10) |
| LIBRARY (Movies / Series) | none | out of scope (LIM-11) |

## 2.2 Matrix

### UX — screens and visual

| ID | Feature / screen | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| UX-01 | Launch destination | VM `start`, `ui/FluxApp.kt` | STARTING, then TV / quick setup / Settings (§1.3) | — | main, ui `HomeScreen` | = Android | Probe home menu every launch | DIFFERENT | J-01, J-14 | — |
| UX-02 | Starting screen | `ui/startup/StartingScreen.kt` | "MotionTV" 56 sp accent, pulsing message, progress (§1.3) | R-01 | — | = Android | none; Watch shows "Loading channels…" text | NOT IMPLEMENTED | SC, J-14 | — |
| UX-03 | Quick setup START (phone QR) | WS `TvStart`, `setup/PhoneSetupServer.kt` | QR + code, phone sends the playlist (§1.8) | A-01 | — | = Android | none | PLATFORM BLOCKED | TV | LIM-01 |
| UX-04 | Quick setup CHOOSE | WS `TvChoose` | three cards, login focused (§1.8) | A-02 | — | = Android | none | NOT IMPLEMENTED | SC, J-02 | — |
| UX-05 | Quick setup SIGN_IN | WS `SignInPage` | three fields, Show the password, Sign in (§1.8) | A-03, A-04, A-05 | ui `SetupScreen` (fields only) | = Android | Xtream fields are rows of the probe Setup | DIFFERENT | SC, J-02 | LIM-03 (keyboard) |
| UX-06 | Quick setup LINK | WS `LinkPage` | one field, Add the link (§1.8) | R-02 | ui `SetupScreen` | = Android | M3U link is a row of the probe Setup | DIFFERENT | SC, J-16 | LIM-03 |
| UX-07 | Quick setup Loading | WS | "Loading your channels" + line (§1.8) | R-03 | — | = Android | none | NOT IMPLEMENTED | SC, J-03 | — |
| UX-08 | All set + auto-start | WS, PU `rememberAutoStart` | counts, Watch live TV now, TV in 5 s (§1.8) | R-04 | — | = Android | none | NOT IMPLEMENTED | J-03 | — |
| UX-09 | Not added card | WS, PU `AddStatusCard` | "Not added" + message + "Nothing was changed." | R-05 | — | = Android | none | NOT IMPLEMENTED | J-02, J-16 | — |
| UX-10 | Step header | WS `Header`, `StepDots` | logo, "Step N of 3" | A-01 | — | = Android | none | NOT IMPLEMENTED | SC | — |
| UX-11 | No-channels hint | EM `NoChannelsHint` | three states, Open Settings pill (§1.4.6) | R-06 | ui `WatchScreen.render` | = Android | "No channels" / "OK: Setup · Back: home" | DIFFERENT | SC, J-01 | — |
| UX-12 | Channel banner | OV `ChannelInfoBanner` | content-width card: number, logo, name 2 lines + badge, category, Now/Next (§1.4.1) | A-06, A-07 | ui, css `.banner` | = Android | full-width card (1728 px measured); number, name, group, and a probe status line ("H264_AAC · playing after 0.4 s"); no logo, badge, Now/Next | PARTIAL | SC, J-07 | LIM-06 (guide) |
| UX-13 | Clock card with banner | OV `ClockCard` | top-right, time 60 sp, date 22 sp | A-06 | — | = Android | none | NOT IMPLEMENTED | SC | — |
| UX-14 | Banner duration | VM `BANNER_MS` | 4.5 s; 7 s with guide | — | ui `BANNER_MS` | = Android | 4.5 s; no guide | PARTIAL | J-07 | LIM-06 |
| UX-15 | Reconnecting screen | `ui/easymode/Reconnecting.kt` | §1.4.4 | R-07 | ui, css `rc-*` | = Android | ported (dp × 2) | NOT TESTED | SC, J-13 | — |
| UX-16 | Connection notice | `ui/easymode/StreamNotices.kt` | top-right, four texts | R-08 | ui `.corner-notice`, pb | = Android | corner notice exists | NOT TESTED | SC, J-13 | — |
| UX-17 | Number entry overlay | OV `NumberEntryOverlay` | §1.4.2 | R-09 | — | = Android | none | NOT IMPLEMENTED | SC, J-11 | LIM-05 (keys) |
| UX-18 | Hold-for-Settings ring | OV `HoldForSettingsHint` | from 400 ms, two texts (§1.4.3) | R-10 | — | = Android | none | NOT IMPLEMENTED | SC, J-10 | — |
| UX-19 | Transient message | OV `TransientMessage` | top-centre scrim, 22 sp, 2.5 s | R-11 | — | = Android | none | NOT IMPLEMENTED | J-12 | — |
| UX-20 | List panel | CL | 844 dp [1688 px], `0xF2080C14` (§1.5.2) | A-08* | css `.mtv-list` | = Android | 1686 px, `rgba(8,12,20,0.9)` (measured) | PARTIAL | SC | — |
| UX-21 | List header | CL, CO `SectionTitle` | title 30 sp, count 20 sp, clock 34 sp, badge, connection badge | A-08* | css `.mtv-title` etc. | = Android | title 57 px, count 38 px, clock 66 px (measured; dp × 2 is 60 / 40 / 68); no badge, no connection badge | PARTIAL | SC | LIM-04 (font) |
| UX-22 | Rail | CL `RailButton` | Settings · Playlists · Movies · Series (§1.5.2) | A-08 | ui, css `.mtv-rail` | = Android for Settings and Playlists | Settings only; tile 100 px | PARTIAL | SC, J-05 | LIM-11 (Movies/Series) |
| UX-23 | Category entries | CL | Favorites, All channels, groups in order; no group only in All (§1.5.3) | A-08 | ui `buildCategories` | = Android | groups only; channels without a group gathered in "Other channels"; no Favorites, no All | DIFFERENT | J-05 | — |
| UX-24 | Category row look | CO `CategoryRow` | 250 dp wide, ≈ 47 dp high, 20 sp, focus border | A-08 | css `.mtv-cats .mtv-row` | = Android | 500 × 90 px, 36 px text, focus without the white border | PARTIAL | SC | LIM-04 |
| UX-25 | Number shown in a row | CO `ChannelRow`, CR* `merge` | the channel's own number | A-08 | ui `listKey` render | = Android | position inside the category (`i + 1`): a channel is "1" in one category and "7" in All | DIFFERENT (defect) | J-05, CR | — |
| UX-26 | Channel row, one line | CO `ChannelRow` | ≈ 50 dp [≈ 100 px] high, 22 sp name, 58 dp number | A-08 | css `.mtv-chans .mtv-row` | = Android | 90 px + 6 px gap, 40 px name, 110 px number | PARTIAL | SC | LIM-04 |
| UX-27 | Channel row, two lines | CO `ChannelRow` | programme + time left when a guide is loaded and "What is on in the list" is on (≈ 71 dp) | A-07 (banner only) | — | = Android | none | NOT IMPLEMENTED | SC | LIM-06 |
| UX-28 | Logos | CO, OV, CM | 44 dp in rows, 64 dp in banner / More | A-07 | — | = Android | none | NOT IMPLEMENTED | SC | — |
| UX-29 | Badges and shown names | `ui/easymode/ShownNames.kt`, `SharedStart.kt` | quality tag as badge, tidy capitals, shared start trimmed | — | — | = Android | raw names | NOT IMPLEMENTED | SC, UT | — |
| UX-30 | Favorite star | CO | ★ 22 sp `#FFC53D` | — | — | = Android | none | NOT IMPLEMENTED | SC, J-12 | — |
| UX-31 | Playing channel mark | CO | ▶ 14 sp, row `#1E2A3A` when not focused | A-08 | ui `.mtv-mark` | = Android | ▸ (another glyph), no background | PARTIAL | SC | — |
| UX-32 | Focus indicator | CO, theme | accent fill + 3 dp [6 px] white outline everywhere | A-08, A-09 | css `.focus` | = Android | list rows: accent fill without outline; Probe menus: outline | DIFFERENT | SC | — |
| UX-33 | Cut names slide | CO `slidesWhenCut` | focused row marquee | — | — | = Android | ellipsis | NOT IMPLEMENTED | TV | — |
| UX-34 | More chip on focused row | CO `MoreKeyHint` | ▶ + info icon | — | — | = Android | none | NOT IMPLEMENTED | SC | — |
| UX-35 | Hint strip texts | CL | exact strings (§1.5.5) | A-08* | ui | = Android | "OK: watch • ◀: categories • Back: leave" and two others | DIFFERENT | SC | — |
| UX-36 | Empty-category texts | CL | four texts (§1.5.1 J) | — | — | = Android | — | NOT IMPLEMENTED | J-12 | — |
| UX-37 | Search field | `ui/easymode/ChannelSearch.kt`, CL | "Find a channel" above the categories | — | — | = Android | none | NOT IMPLEMENTED | J-05 | LIM-03 |
| UX-38 | More panel | CM | §1.6 | R-12 | — | = Android | none | NOT IMPLEMENTED | SC, J-09 | LIM-06 |
| UX-39 | More gap cards | CM `guideReadiness` | five texts (§1.6 J) | R-13 | — | = Android | none | NOT IMPLEMENTED | SC, J-09 | LIM-06 |
| UX-40 | Settings menu | AS, `ui/admin/TvSettingsLayout.kt` | "MotionTV Settings", rows + detail panel (§1.9) | A-09 | ui `SetupScreen` | = Android | probe "Setup" list | DIFFERENT | SC, J-10 | — |
| UX-41 | PIN gate | AS `PinGate` | §1.9 | R-14 | — | = Android | none | NOT IMPLEMENTED | J-15 | — |
| UX-42 | Playlists section | PU `PlaylistsSection` | tiles, saved playlists, status cards (§1.9.1) | R-15 | — | = Android | none | NOT IMPLEMENTED | SC, J-16 | LIM-01 (phone tile) |
| UX-43 | Channels & favorites | AS `ChannelsSection` | toggle + list, OK toggles ★ | R-16 | — | = Android | none | NOT IMPLEMENTED | J-12 | — |
| UX-44 | Preferences | AS `TvPreferences` | 11 items in order (§1.9.5) | R-17 | — | = Android, blocked items marked (SET-*) | none | NOT IMPLEMENTED | J-15 | LIM-07..09 |
| UX-45 | Diagnostics section | AS `DiagnosticsSection` | viewer-level facts, Check this channel | R-18 | ui `ResultsScreen`, `InfoScreen` | = Android | developer probe screens | DIFFERENT | J-13 | — |
| UX-46 | Updates section | AS `UpdatesSection` | "Google Play" | A-09 | — | Samsung store wording | none | NOT IMPLEMENTED | SC | LIM-12 |
| UX-47 | Playlists chooser | `ui/easymode/PlaylistChooser.kt` | §1.9.6 | — | — | = Android | none | NOT IMPLEMENTED | J-05 | — |
| UX-48 | Text size on TV | `ui/theme` `ScaledText` | 100 / 125 / 150 % of every Easy Mode sp; list widths grow | — | — | = Android | none | NOT IMPLEMENTED | SC at 3 sizes | — |
| UX-49 | Colours | `ui/theme/Theme.kt` | tokens §1.14 | all | css | = Android | accent and muted match; list background alpha 0.90 vs 0.95 | PARTIAL | SC | — |
| UX-50 | Typeface | system Roboto | Roboto | all | css `font-family` | metrics as close as possible | SamsungOne / fallback | DIFFERENT | SC | LIM-04 |
| UX-51 | Overscan margins | CO `overscan` | 48 × 27 dp [96 × 54 px] | all | css | = Android | 96 px left measured; title top 52 px | NOT TESTED | SC | — |
| UX-52 | Viewer sees no probe text | — | no engineering text on viewer screens | — | ui banner, Setup | = Android | banner shows codec and start time; Setup shows lab, buffer, calibration | DIFFERENT | SC | — |

\* `A-08` is from an older Android build than the baseline (panel 774 dp, hint without "▶: more"): it
shows the look, not the current geometry or words. Recapture R-19 replaces it.

### NAV — remote control and transitions

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| NAV-01 | ▲ / CH+ on the picture | MA `zap`, VM `step` | next channel, wraps | — | ui `key`, `src/core/steps.ts` | = Android | same | NOT TESTED | J-11, SM | — |
| NAV-02 | ▼ / CH− on the picture | MA, VM | previous channel, wraps | — | ui | = Android | same | NOT TESTED | J-11 | — |
| NAV-03 | Quick run | `ui/ChannelSteps.kt` | 400 ms run, last tuned after 700 ms, banner each step | — | `src/core/steps.ts` | = Android | ported, unit tested | NOT TESTED | J-11, UT | — |
| NAV-04 | Held zap pace | `ui/ChannelSteps.kt` `HeldZapPace` | 2 / 4 / 6 s, 500 / 200 / 100 ms, brief banner | — | `src/core/steps.ts` | = Android | ported; no brief banner variant | PARTIAL | J-11, TV | — |
| NAV-05 | Arrow repeats wait for a frame | `ui/components/HeldArrowGate.kt` | repeats dropped until drawn | — | ui | = Android | not found in review | NOT IMPLEMENTED | TV | — |
| NAV-06 | ◀ on the picture | MA (`LEFT_TO_LAST_CHANNEL` false) | banner only | — | ui | = Android | same | NOT TESTED | J-07 | — |
| NAV-07 | ▶ / Info on the picture | MA | toggle banner | — | ui | = Android | same | NOT TESTED | J-07 | — |
| NAV-08 | Guide key | MA | toggle banner | — | keys | = Android | not registered | NOT IMPLEMENTED | TV | LIM-05 |
| NAV-09 | OK tap on the picture | MA, VM | open list (§1.4.5 order) | — | ui `okReleased` | = Android | same order | NOT TESTED | J-08 | — |
| NAV-10 | OK hold 2 s | MA `HOLD_FOR_SETTINGS_MS` | Settings (after PIN) | R-10 | ui `HOLD_FOR_SETUP_MS` | = Android | probe Setup; no ring; release taken from repeats stopping if no key-up (700 ms) | PARTIAL | J-10, TV | — |
| NAV-11 | OK on reconnecting screen | MA, `NotOnWayOut.kt` | way-out channel, else retry | R-07 | ui | = Android | ported | NOT TESTED | J-13 | — |
| NAV-12 | OK with no channels | MA | Settings | R-06 | ui | = Android | probe Setup | PARTIAL | J-01 | — |
| NAV-13 | Back on the picture | EM `BackHandler` | list; nothing when there are no channels | — | ui | = Android | list; with no channels → Probe home | DIFFERENT | J-10 | LIM-13 |
| NAV-14 | Back in the list | EM, CL | leave MotionTV at once | — | ui `listKey` | = Android | same | NOT TESTED | J-10, J-14 | — |
| NAV-15 | Back with More open | EM | close More first | — | — | = Android | no More | NOT IMPLEMENTED | J-09 | — |
| NAV-16 | Back with search text | CL | clear the search first | — | — | = Android | no search | NOT IMPLEMENTED | J-05 | — |
| NAV-17 | CH± in the list | MA (overlay ignored) | zap; list closes | — | ui `listKey` | = Android | moves the focus a page (7 rows); list stays | DIFFERENT | J-11 | — |
| NAV-18 | Digits | MA `onDigit` | number entry (§1.4.2) | R-09 | keys | = Android | digits not registered | NOT IMPLEMENTED | J-11, TV | LIM-05 |
| NAV-19 | PRE-CH (last channel) | MA | previous channel, or banner | — | keys | = Android | not registered | NOT IMPLEMENTED | J-11, TV | LIM-05 |
| NAV-20 | Menu / Settings key | MA | Settings | — | — | = Android where the TV gives the key | not registered | PLATFORM BLOCKED | TV | LIM-05 |
| NAV-21 | Media next / previous | MA | CH+ / CH− | — | keys | = Android | not registered | NOT IMPLEMENTED | TV | LIM-05 |
| NAV-22 | Volume, Mute, Home, Exit | MA | never taken | — | keys | = Android | never registered | NOT TESTED | TV | — |
| NAV-23 | Quick setup Back | WS | §1.8 table | — | — | = Android | — | NOT IMPLEMENTED | J-10 | — |
| NAV-24 | Settings Back | AS | §1.9 G (section → menu → TV) | — | ui `SetupScreen` | = Android | Setup → previous screen | DIFFERENT | J-10 | — |
| NAV-25 | Back to TV / Exit MotionTV rows | AS | menu rows | A-09 | ui `HomeScreen` "Leave" + confirm | = Android | Probe "Leave" with an OK/Back confirm dialog | DIFFERENT | J-14 | — |
| NAV-26 | Leaving Settings | VM `exitAdmin` | TV (retune) or quick setup | — | ui | = Android | back to the probe screen it came from | DIFFERENT | J-10 | — |
| NAV-27 | TV standby closes Settings | VM `closeSettingsForStandby` | Settings / setup closed if channels exist | — | — | = Android | none | NOT IMPLEMENTED | TV | LIM-14 |
| NAV-28 | Home and return | MA `onStop`, VM `onOpenedAgain` | stop, retune on return | — | main `visibilitychange` | = Android | stop when hidden, resume when shown | NOT TESTED | J-14, TV | — |
| NAV-29 | Returning viewer lands on TV | VM `start` | TV on the start channel, no key | — | main | = Android | Probe home, then OK on *Watch TV* | DIFFERENT | J-14 | — |
| NAV-30 | Rail Playlists | CL | opens the chooser | — | — | = Android | — | NOT IMPLEMENTED | J-05 | — |

### FOCUS — focus behaviour

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| FOCUS-01 | Focus never tunes | CL | only OK tunes | — | ui | = Android | same; the smoke test checks it | NOT TESTED | J-06, SM | — |
| FOCUS-02 | List opens on | CL `browseStartKey` | Favorites (only-favorites on), else the playing channel's group, else All; focus on the playing channel | A-08 | ui `openList` | = Android | the playing channel's group; no Favorites / All | PARTIAL | J-08 | — |
| FOCUS-03 | Category preview delay | CL `PREVIEW_DELAY_MS` | channels follow the focused category after 140 ms | — | ui `showCategory` | = Android | at once on each step | DIFFERENT | J-05, TV | — |
| FOCUS-04 | Back into channels | CL `ListPlace` | last focused channel of that list, else playing, else first | — | ui `showCategory` | = Android | playing channel, else the first | DIFFERENT | J-05 | — |
| FOCUS-05 | Back into categories | CL | the shown category, scrolled into view | — | ui | = Android | the shown category | NOT TESTED | J-05 | — |
| FOCUS-06 | ◀ into the rail | CL | fresh press only | — | ui `listKey` | = Android | also on a held ◀ | DIFFERENT | J-05 | — |
| FOCUS-07 | ▲ ▼ at the ends of a column | CL (LazyColumn) | stop, no wrap | — | ui | = Android | stop | NOT TESTED | J-05 | — |
| FOCUS-08 | Scrolling window | CL `InstantScroll` | no animation; keeps the focused row in view | A-08 | ui `LIST_ROWS = 8`, window from focus − 3 | = Android | fixed 8 rows; window rule not compared | NOT TESTED | SC, TV | — |
| FOCUS-09 | OK on the playing channel | VM `selectChannel` | list closes, banner, no retune | — | ui | = Android | same | NOT TESTED | J-08 | — |
| FOCUS-10 | Hold OK on a channel | CL, CO `RemoteOk` | toggle favorite; removing in Favorites moves focus to the neighbour | — | — | = Android | none | NOT IMPLEMENTED | J-12 | — |
| FOCUS-11 | ▶ on a channel → More | CL | More follows the focused channel, takes no focus | R-12 | — | = Android | ▶ does nothing in channels | NOT IMPLEMENTED | J-09 | — |
| FOCUS-12 | ▲ on the first category → search | CL | search field | — | — | = Android | stays | NOT IMPLEMENTED | J-05 | — |
| FOCUS-13 | Quick setup first focus | WS | per page (§1.8) | A-01..05 | — | = Android | — | NOT IMPLEMENTED | J-02 | — |
| FOCUS-14 | Settings focus return | AS `menuKey` | the section's own row | — | — | = Android | — | NOT IMPLEMENTED | J-10 | — |
| FOCUS-15 | Watch-now focus and countdown | PU `WatchButton` | moving off stops auto-start | R-04 | — | = Android | — | NOT IMPLEMENTED | J-03 | — |

### PLAY — playback experience

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| PLAY-01 | Start channel | `ui/StartChannel.kt` | chosen (Opens on) › the playlist's last › first | — | ui, set `lastChannelKey` | = Android | the last channel (one per app, keyed by name + group) | PARTIAL | J-14 | — |
| PLAY-02 | Last channel saved | VM `saveLastChannel` | 3 s after a tune, per playlist | — | ui | = Android | 3 s, one for the app | PARTIAL | J-14 | — |
| PLAY-03 | Banner after a tune | VM `showBanner` | 4.5 s | A-06 | ui | = Android | 4.5 s | NOT TESTED | J-07 | — |
| PLAY-04 | Busy dots | `StreamNotices.kt` `BUSY_GRACE_MS` | only after 1.5 s of starting or stalling | — | pb `busy`, ui `setBusy` | = Android | at once while connecting; 1.5 s grace only on stalls | DIFFERENT | TV | — |
| PLAY-05 | Retry and recovery | `playback/RecoveryPolicy.kt` | values in PRODUCTION-READINESS | — | `src/core/recovery.ts` | = Android | ported, unit tested | NOT TESTED | J-13, TV | — |
| PLAY-06 | Way out of a channel that is not on | `NotOnWayOut.kt` | other version, else previous channel | R-07 | `src/core/channelVersions.ts`, ui | = Android | ported | NOT TESTED | J-13 | — |
| PLAY-07 | Retune on return | VM `onOpenedAgain` | yes | — | main | = Android | yes | NOT TESTED | J-14, TV | — |
| PLAY-08 | Preload of the next channel | — (Android has none) | — | — | pb, set `preloadNext` | optional, invisible, never on focus, single-player fallback (spec §9) | on by default, while zapping only | NOT TESTED | TV, SM | — |
| PLAY-09 | Maximum quality | VM, `playback/PlayerFactory.kt` | Auto / 720p / 1080p cap | — | — | = Android if AVPlay can cap | none | NOT IMPLEMENTED | TV | LIM-07 |
| PLAY-10 | Even volume | `playback/EvenVolumeAudioProcessor.kt` | loudness levelled, on by default | — | — | — | none | PLATFORM BLOCKED | TV | LIM-08 |
| PLAY-11 | Match refresh rate | `playback/FrameRateController.kt` | off by default in MotionTV | — | — | — | none | PLATFORM BLOCKED | TV | LIM-09 |
| PLAY-12 | Player name (User-Agent) | SR `userAgent` | "" = MotionTV's own | — | set `userAgent` | = Android | probe setting, default `MotionTV/1.0` | PARTIAL | CR, TV | — |
| PLAY-13 | Paused by the system | MA, `FluxPlayerController` | OK resumes; "Paused" notice | — | — | equivalent if Tizen pauses | none | NOT IMPLEMENTED | TV | LIM-15 |

### IPTV — sources

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| IPTV-01 | Several saved playlists | SR `SavedPlaylist` | list, one in use | R-15 | set | = Android | one source (M3U or Xtream) | NOT IMPLEMENTED | J-16 | — |
| IPTV-02 | Xtream form and its words | VM `signInFormProblem` | four texts (§1.9.2) | A-03..05 | `src/core/xtream.ts`, ui | = Android | the address check exists; other words | PARTIAL | J-02 | — |
| IPTV-03 | Xtream sign-in | `data/xtream/XtreamClient.kt`, `XtreamLogin.kt` | player_api, account facts | — | src, `src/core/xtream.ts` | = Android | ported | NOT TESTED | J-03, TV | — |
| IPTV-04 | Xtream lineup | `data/remote/PlaylistFetcher.kt` | live categories + streams, get.php fallback | — | src | = Android | same paths | NOT TESTED | J-03, TV | — |
| IPTV-05 | Add: saved only once it loads | VM `addPlaylist`, `addSignIn` | Checking → Added / Already saved / Not added | R-05 | ui `SetupScreen` | = Android | the field is saved as typed; loading happens in Watch | DIFFERENT | J-02, J-16 | — |
| IPTV-06 | Already saved | VM | "This playlist is saved already, as “name”." | — | — | = Android | — | NOT IMPLEMENTED | J-16 | — |
| IPTV-07 | Playlist name | VM `defaultName` | host without www, "(2)", "My Playlist" | — | — | = Android | — | NOT IMPLEMENTED | J-16 | — |
| IPTV-08 | Load problem words | VM `describeProblem` | §1.9.3 | R-05 | ui `loadMessage`, src | = Android | probe wording ("Channels not loaded: …") | DIFFERENT | J-13, J-16 | — |
| IPTV-09 | Channel numbers | CR* `merge` | tvg-chno, else kept across refreshes, else after the last | A-08 | src (`number: i + 1`) | = Android | position in the playlist; changes when the playlist changes | DIFFERENT | UT, J-11 | — |
| IPTV-10 | Channel identity, duplicates | CR* `stableId` | id:tvg-id or name + address hash; duplicates dropped | — | src `key` (name + group) | = Android | name + group; duplicates kept and confused | DIFFERENT | UT | — |
| IPTV-11 | Group order and "no group" | CL | first appearance; no group only in All | A-08 | ui `buildCategories` | = Android | first appearance; "Other channels" | DIFFERENT | J-05 | — |
| IPTV-12 | Cached lineup and refresh | CR*, `data/cache/PlaylistCache.kt`, `work/` | cache; refresh every 6 / 12 / 24 h (12 default) | — | `src/app/channelCache.ts`, src | = Android | IndexedDB cache; refresh after 1 h with a random 5–20 s wait | PARTIAL | J-14 | — |
| IPTV-13 | First load wait and retry | VM `start`, `recoverFirstLoad` | up to 20 s on Starting; retry 15 s doubling to 15 min and on network return | R-06 | ui `WatchScreen` | = Android | one attempt; message stays | NOT IMPLEMENTED | J-01, J-13 | — |
| IPTV-14 | TV guide (XMLTV) | `data/guide/GuideRepository.kt`, `XmltvParser.kt` | from `url-tvg` etc., xmltv.php, or a set link; cached | A-07 | — (`src/core/m3u.ts` reads the links) | = Android | none | NOT IMPLEMENTED | J-09, TV | LIM-06 |
| IPTV-15 | Phone setup | `setup/PhoneSetupServer.kt` | local web server, QR, code | A-01 | — | = Android | none | PLATFORM BLOCKED | TV | LIM-01 |
| IPTV-16 | Demo playlist | `play/demo-playlist.m3u` | "No provider yet", "Use sample test playlist" | A-02 | — | = Android | none | NOT IMPLEMENTED | J-02 | — |
| IPTV-17 | Manage a playlist | AS `PLAYLIST`, `ui/Accounts.kt` | use, refresh, rename, guide link, edit link / sign-in, check account, delete | — | — | = Android | — | NOT IMPLEMENTED | J-16 | — |
| IPTV-18 | Viewer switching | VM `watchPlaylist` | chooser on the rail | — | — | = Android | — | NOT IMPLEMENTED | J-05 | — |
| IPTV-19 | Credentials kept private | `util/`, `data/cache/DiagnosticsStore.kt` | never in logs or exports; password masked, "Show the password" | A-03 | `src/core/redact.ts`, set `setSecrets` | = Android | redaction in records and exports; password masked; no "Show the password" | PARTIAL | UT, CR | — |
| IPTV-20 | Local playlist file | AS "Source is a local file" | file path | — | — | where the TV allows | — | NOT IMPLEMENTED | TV | LIM-10 |

### SET — settings and persistence

| ID | Feature | Android source | Android behaviour | Shot | Tizen file | Expected Tizen | Actual Tizen | Status | Validation | Limitation |
|---|---|---|---|---|---|---|---|---|---|---|
| SET-01 | Store | SR (DataStore) | `flux_settings`, per-playlist records (§1.13) | — | set (localStorage `motiontv.poc.settings`) | same model, Tizen storage | flat probe record | DIFFERENT | J-14 | — |
| SET-02 | Favorites | SR `favorites` per playlist | by stable id | — | — | = Android | — | NOT IMPLEMENTED | J-12, J-14 | — |
| SET-03 | Show only favorite channels | SR `favoritesOnly` | zapping and list use Favorites | — | — | = Android | — | NOT IMPLEMENTED | J-12 | — |
| SET-04 | Settings PIN | SR `adminPin` | gate before Settings; quick setup does not fit | — | — | = Android | — | NOT IMPLEMENTED | J-15 | — |
| SET-05 | Text size on TV | SR `textSizePercent` | 100 | — | — | = Android | — | NOT IMPLEMENTED | J-15 | — |
| SET-06 | What is on in the list | SR `programmeInList` | true | — | — | = Android | — | NOT IMPLEMENTED | J-15 | LIM-06 |
| SET-07 | Tidy capitals | SR `tidyNames` | true | — | — | = Android | — | NOT IMPLEMENTED | J-15 | — |
| SET-08 | Even volume | SR `evenVolume` | true | — | — | — | — | PLATFORM BLOCKED | TV | LIM-08 |
| SET-09 | Maximum quality | SR `maxVideoHeight` | Auto | — | — | = Android | — | NOT IMPLEMENTED | J-15 | LIM-07 |
| SET-10 | Match refresh rate | SR `frameRateMatching` | false | — | — | — | — | PLATFORM BLOCKED | TV | LIM-09 |
| SET-11 | Start with the TV | SR `startOnBoot`, `BootReceiver.kt` | true | — | — | — | — | PLATFORM BLOCKED | TV | LIM-16 |
| SET-12 | When MotionTV opens | SR `openOnChosenChannel`, `startChannelStableId` | last channel | — | — | = Android | — | NOT IMPLEMENTED | J-15 | — |
| SET-13 | Playlist refresh | SR `refreshIntervalHours` | 12 h | — | src `REFRESH_AFTER_MS` (1 h) | = Android | fixed 1 h | DIFFERENT | J-15 | — |
| SET-14 | Player name | SR `userAgent` | "" | — | set `userAgent` | = Android | probe row | PARTIAL | J-15 | — |
| SET-15 | Unreadable settings | SR | empty settings → Settings opens | — | set (`catch` → defaults) | = Android | defaults → Probe home | PARTIAL | UT | — |
| SET-16 | Developer settings apart | — | (Android: Diagnostics only) | — | ui `SetupScreen` | lab, reference stream, buffer, preload, calibration in a separate developer interface (spec §10) | mixed with the provider fields | DIFFERENT | CR | — |
| SET-17 | Everything restored on relaunch | SR, VM `start` | playlist, channel, favorites, preferences | — | set, `channelCache.ts` | = Android | source, last channel, cached lineup | PARTIAL | J-14, J-15 | — |

## 2.3 Remote-control behaviour matrix (Android vs Tizen today)

| Key (Tizen name / code) | Context | Android | Tizen today | Status |
|---|---|---|---|---|
| ArrowUp 38 / ArrowDown 40 | picture | zap ±1 (paced) | zap ±1 (paced) | NOT TESTED |
| ArrowUp / ArrowDown | list | move focus | move focus | NOT TESTED |
| ArrowLeft 37 | picture | banner | banner | NOT TESTED |
| ArrowLeft | list channels / categories | More close · categories / rail (fresh press) | categories / rail (any press) | DIFFERENT |
| ArrowRight 39 | picture | toggle banner | toggle banner | NOT TESTED |
| ArrowRight | list channels | open More | nothing | NOT IMPLEMENTED |
| Enter 13 tap | picture | list (§1.4.5) | list (same order) | NOT TESTED |
| Enter hold 2 s | picture | Settings + ring | probe Setup, no ring | PARTIAL |
| Enter hold | list channel | favorite | nothing | NOT IMPLEMENTED |
| Return 10009 | picture | list / nothing | list / Probe home | DIFFERENT |
| Return | list | close More · clear search · leave | leave | PARTIAL |
| ChannelUp 427 / ChannelDown 428 | picture | zap | zap | NOT TESTED |
| ChannelUp / ChannelDown | list | zap, close list | page the focus | DIFFERENT |
| 0–9 (48–57) | picture / list | number entry | not registered | NOT IMPLEMENTED |
| PreviousChannel | any | previous channel | not registered | NOT IMPLEMENTED |
| Info 457 | any | toggle banner | toggle banner (picture) | NOT TESTED |
| Guide | any | toggle banner | not registered | NOT IMPLEMENTED |
| ChannelList, Tools, Menu | any | (Menu) Settings | not registered / not available | PLATFORM BLOCKED (LIM-05) |
| MediaTrackNext / Previous | any | CH+ / CH− | not registered | NOT IMPLEMENTED |
| ColorF2Yellow 405 | picture | — (no meaning on Android) | sound check (probe) | DIFFERENT (Tizen only; developer feature) |
| Volume, Mute, Home, Exit | any | system | system | NOT TESTED |

## 2.4 Counts

| Group | Rows | NOT TESTED | PARTIAL | DIFFERENT | NOT IMPLEMENTED | PLATFORM BLOCKED |
|---|---|---|---|---|---|---|
| UX | 52 | 3 | 9 | 12 | 27 | 1 |
| NAV | 30 | 10 | 3 | 6 | 10 | 1 |
| FOCUS | 15 | 5 | 1 | 3 | 6 | 0 |
| PLAY | 13 | 5 | 3 | 1 | 2 | 2 |
| IPTV | 20 | 2 | 3 | 5 | 9 | 1 |
| SET | 17 | 0 | 3 | 3 | 8 | 3 |
| **All** | **147** | **25** | **22** | **30** | **62** | **8** |

Counted from the tables above by script (`python3` over the rows' ninth column), not by hand.

IDENTICAL: 0 of 147. The strongest areas are the picture's remote rules, zapping, recovery and the
list's basic two-column navigation, which the probe already ports from Android; they still need
journey and TV evidence.
