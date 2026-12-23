# Android TV UX parity

The specification "100% Android TV UX and Navigation Parity" makes Android MotionTV's own source
the single source of truth for this app's screens, navigation and remote behaviour. Phase A
(reverse engineering, parity matrix, limitations, plan) was reviewed and decisions D-01..D-08 were
approved as recommended. Phases B (app shell and navigation), C (IPTV sources) and D (Android's
screens) are done and checked on the desktop; phase E (visual refinement) is done on the desktop for
the Live TV screens, Settings and the quick setup, measured against renders of Android's own
composables. None has been run on a TV.

- Android source read: `oaatiq/FluxTV` at `69d97c83` (MotionTV is its `play` build), TV layout,
  read only.
- Tizen compared: this repository at `1a10f53` (phase A), then as changed by phases B to E.

## Documents

| # | Document | Spec deliverables (§18) |
|---|---|---|
| 1 | [01-ANDROID-UX-REFERENCE.md](01-ANDROID-UX-REFERENCE.md) | 1 UX reference spec · 5 focus and navigation state diagrams · 6 Xtream journey · 7 M3U journey · 8 Live TV screen · 9 More panel · 10 settings and persistence |
| 2 | [02-PARITY-MATRIX.md](02-PARITY-MATRIX.md) | 2 parity matrix (147 rows) · 3 screen hierarchy comparison · 4 remote-control behaviour matrix |
| 3 | [03-GAPS-LIMITATIONS-ROADMAP.md](03-GAPS-LIMITATIONS-ROADMAP.md) | differences · 13 platform limitation register · decisions · 14 implementation roadmap |
| 4 | [04-JOURNEYS-AND-VALIDATION.md](04-JOURNEYS-AND-VALIDATION.md) | 11 screenshot comparison report · 12 journey suite J-01..J-16 · 15 final report gate |
| 5 | [05-LIBRARY-AND-GUIDE.md](05-LIBRARY-AND-GUIDE.md) | Movies, Series and the TV guide (after phase E; it supersedes what the phases below say of D-05 and of the saved guide) |
| — | [screenshots/](screenshots) | phase A side-by-side captures (Android left, Tizen right); [screenshots/phase-b/](screenshots/phase-b), [screenshots/phase-c/](screenshots/phase-c) and [screenshots/phase-d/](screenshots/phase-d) the viewer build's screens after phases B, C and D; [screenshots/phase-e/](screenshots/phase-e) Android's renders beside the Tizen captures, as measured in phase E |
| — | [`dev/journeys.js`](../../dev/journeys.js) | the journeys that run without a TV (`npm run journeys`: viewer build, mock TV, 148 checks) |
| — | [`tools/android-references/`](../../tools/android-references) | draws Android's TV composables at `69d97c83` on the JVM, for the phase E references (D-08) |
| — | [`tools/parity-measure.py`](../../tools/parity-measure.py) | measures each text's ink, size and colour between an Android render and a Tizen capture |
| — | [`dev/parity-shots.js`](../../dev/parity-shots.js) | re-renders the phase A Tizen captures and measures the list (developer build) |

Not yet producible, and why: journeys on a Samsung TV, and with them the final report (deliverable
15), which comes after phase F on the test TVs; a comparison of the reconnecting screens with
Android (rendered, but the journeys have no Tizen capture of them yet).

## Phase B: what changed

- **Two builds from one source (D-07).** `npm run build` makes the viewer build
  (`src/app/main.ts`), which has Android MotionTV's screens only and nothing of the probe.
  `npm run build:dev` makes the developer build (`src/app/devmain.ts`): the probe's home, tests and
  Setup, with MotionTV's screens behind *Watch TV*. `tools/bundle.js` bundles only what the entry
  reaches, and `tests/builds.test.js` checks it.
- **App shell** (`src/app/shell.ts`): the start-up screen (`starting.ts`, "Starting television…" /
  "Preparing television…", 20 s at most), then TV on the last channel. With no playlist, Settings
  opens on Playlists. Settings stops the stream, and leaving it tunes the channel again.
- **Remote** (`src/platform/keys.ts`, `src/app/live.ts`, `src/app/screen.ts`): digits and the
  number entry, PRE-CH, Guide, Menu and ⏭ ⏮, each registered where the TV offers it. CH± zap and
  close the list. Info and Guide work only over the picture. Holding OK shows the ring, then opens
  Settings on letting go. Held arrows wait for the frame (HeldArrowGate).
- **List focus**: a 140 ms category preview, the last focused channel and its category remembered
  while the list is open (Android's `ListPlace`), ◀ into the rail on a fresh press only, and the
  channel's own number in each row.
- **Overlays**: the number entry, "No channel N", the hold ring, the no-channels hint in its three
  states, and the waiting dots after 1.5 s. A failed first load is tried again after 15 s, doubling
  to 15 min.
- **Settings frame** (`src/app/admin.ts`): the "MotionTV Settings" menu with its panel, Playlists
  (an interim one-provider form until phase D), Updates (Samsung wording, D-06), Back to TV and
  Exit MotionTV. Back goes up one step and returns the focus to the part left.

Not in phase B, as planned: the quick setup (phase D); saved playlists and Android's numbering
(phase C); favorites, Preferences, Diagnostics, More and the guide (phases C–D); the D-01, LIM-05,
LIM-13 and LIM-14 spikes, which need the test TV. Sizes follow Android's code (2 px per dp and sp)
but have not been compared with captures yet (phase E, D-08).

## Phase C: what changed

- **Saved playlists** (`src/app/playlists.ts`): links and logins saved as Android's SavedPlaylist,
  one in use, favorites and the last channel per playlist. The probe's single provider record is
  moved in once.
- **Lineup** (`src/core/lineup.ts`): Android's ChannelRepository numbering and identities (tvg-chno,
  numbers kept across refreshes, SHA-1 identities, moved servers, renumbering), and its categories:
  Favorites, All channels, then the groups. OK held on a channel toggles a favorite, with ★.
- **Settings › Playlists** (`src/app/playlistsUi.ts`, `playlistFlows.ts`, `words.ts`): Android's
  section, add flows and words (Checking, Added with TV starting in 5 s, Already saved, Not added),
  saved playlist rows, Use this playlist, and the playlist page (Refresh now, Rename, Change link or
  sign-in, Programme guide, Delete).
- **Programme guide** per D-02 (`src/core/xmltv.ts`, `src/core/inflate.ts`, `src/app/guide.ts`):
  Android's XmltvParser and Guide, read on the TV as the guide downloads; kept current as Android
  keeps it; the playlist page says how it stands. The account's short EPG is read, for the banner and
  More in phase D.

Not in phase C, as planned: the quick setup, Now/Next in the banner and the list, More, "Let viewers
switch playlists", "Show only favorite channels" and the other Preferences (phase D). Recorded
differences: no phone tile (LIM-01), no local file (LIM-10), the login tile's "Live TV" without
Films/Series (D-05), no saved guide after a restart, no live account check on the playlist page.

## Phase D: what changed

- **Channel list and banner** (`src/app/listView.ts`, `live.ts`): Android's rows with what is on and
  the minutes left, the playing mark, ★, the hint strip for each column, the connection badge under the title while
  the network is lost or slow, Find a channel (typed with
  the TV keyboard, "Find “…”" with its count), and the banner with Now and Next and the clock card.
- **More** (▶ on a channel): Now with its bar, Next and Watch; Android's gap cards when there is no
  guide or no programme. ◀ and Back close it; nothing it does changes what plays.
- **Settings sections** (`src/app/settingsPages.ts`, `form.ts`, `textScale.ts`): the menu in
  Android's order; Channels & favorites with Show only favorite channels; Preferences (Text size on
  TV at 100 / 125 / 150 %, What is on in the list, Tidy capitals, Start with the TV as guidance,
  Opens on with its channel chooser, Playlist refresh, Player name, Settings PIN); the PIN gate;
  Diagnostics with the last tune's figures and the history. The Settings clock follows the TV's 12-
  or 24-hour setting, as the list's does. Every time shown (the clocks, the guide, the history) is
  the exact time, checked on the internet (the moment and the zone's offset by its current rules),
  whatever the TV's clock and zone data say; until it answers, the TV's own zone from `tizen.time`,
  with Morocco on GMT since 20 September 2026 even where the TV's data still says GMT+1 (LIM-18).
- **Quick setup** (`src/app/welcome.ts`): on a first start with no playlist and no PIN, Android's
  CHOOSE, SIGN_IN and LINK pages, Loading your channels, All set with the count and TV by itself
  after 5 s, the Not added card, and More options in Settings. Back from Settings returns to it
  while there are no channels.

Not in phase D, recorded in the matrix: the START and PHONE pages (D-01 spike, LIM-01); Even volume,
Maximum quality and Match refresh rate (D-04); Movies and Series (D-05).
After phase D: the Playlists chooser on the rail and "Let viewers switch playlists" (UX-47, IPTV-18,
NAV-30, tizen-D18); the focused row's cut name and programme, which slide once the row is rested on
(UX-33, `src/app/slide.ts`, tizen-D19); and the account's short guide in the banner and More for its
channels the TV guide lacks (D-02 b, `src/app/shortGuide.ts`, tizen-D20). LIM-17 records
that every return to MotionTV counts as opening it, for Opens on.

## Phase E: what changed

Measured against FluxTV's own composables at `69d97c83`, drawn on the JVM at 1920 × 1080 (2 px per
dp) with the journeys' data, as D-08's AVD capture would have drawn them (`tools/android-references`;
the build machine cannot run an emulator). First fifteen Live TV screens, every text's ink
position, size and colour (`tools/parity-measure.py`, doc 04 §4.1): all within 4 px but the hint
strip's width (0.5–0.8 %, two versions of Roboto) and a sliding line.

- **Typeface (D-03, UX-50).** Roboto 3.015 bundled (`app/fonts`, OFL), with the nine symbols
  Android draws from Noto Sans Symbols (▶ ◀ ▲ ▼ ★ → ⏭ ⏮ ✓). The package grows by 231 KB.
- **Hint strip.** Its line is 55 px as Android's, grown to the symbol font's ascent and descent;
  the list's body 771 px.
- **Focus.** Material's focused state layer (black at 10 %) over every focused control but text
  fields and Diagnostics' entries.
- **Larger text (UX-48).** Compose's non-linear font scale tables: at 125 % names are 49 px and
  two-line rows 147 px; at 150 %, 54 px and 160 px (153 px with no programme line, as while no
  guide has been read). No row or text made smaller (spec §4.2).
- **The slide (UX-33)** is measured again when its place changes width: with More open, a
  programme that fits rests whole.
- **Favorites' count** follows a favorite made in Settings › Channels & favorites.
- **Settings and the quick setup** (fifteen more screens: the app's own `AdminScreen` and
  `WelcomeScreen` with its view model, in the play build, reached with the remote's keys). All
  within 4 px but for what D-04, D-05, D-06 and LIM-01 leave out. What they changed:
  - CSS borders made every bordered control (menu rows, buttons, toggles, fields, cards, saved
    playlists) 12 px larger and moved its text 6 px: Compose's border takes no room. They are
    inset shadows now, with Android's paddings.
  - The quick setup's header shares its space as Compose's Row does: "Step 1 of 3" ends at
    1 411 px, not at the right edge.
  - Panel text is trimmed above its first line and below its last, as Compose does; Playlists'
    texts keep Roboto's own line height.
  - Diagnostics' figures are back at Android's 18 sp (they were smaller), its title scrolls with
    the history, and it opens on Check this channel drawn focused.
  - The PIN field is 35 % of the screen, the text size preview wraps, the typed number sits at the
    end of its line, and the gaps are the source's.
- **Start with the TV (LIM-16).** A tester's TV has Autorun Last App on but does not reopen
  MotionTV: many 2019–2020 Samsung TVs reopen only store and built-in apps that way, not apps
  installed from a computer. The Preferences guidance now says so and offers the home screen's
  first place; LIM-16 has the check to run on that TV.

## Where things stand

| | Phase A | After phase B | After phase C | After phase D | After phase E |
|---|---|---|---|---|---|
| Matrix rows | 147 | 147 | 147 | 147 | 147 |
| IDENTICAL | 0 | 0 | 0 | 0 | 0 (no journey has been run on a TV) |
| NOT TESTED (implemented, matches by code review; desktop journey where one exists) | 25 | 51 | 66 | 111 | 118 |
| PARTIAL | 22 | 25 | 28 | 19 | 17 |
| DIFFERENT | 30 | 13 | 5 | 1 | 0 |
| NOT IMPLEMENTED | 62 | 51 | 41 | 9 | 5 |
| PLATFORM BLOCKED | 8 | 7 | 7 | 7 | 7 (LIM-01, -08, -09, -16; see the register) |

Between phases D and E, the Playlists chooser (UX-47) and the sliding names (UX-33) made it 116 /
18 / 1 / 5 / 7; phase E's measurements moved UX-49 (colours) and UX-50 (typeface) to NOT TESTED
(doc 02 §2.4).

Remote-control matrix (doc 02 §2.3): 23 of 24 key/context pairs now behave as on Android, in code
and in the desktop journeys; the other is Back on the quick setup's first page, CHOOSE while START
is missing (LIM-01). None has been pressed on a Samsung TV yet.

Evidence after phase E:

- `npm test`: 318 unit tests.
- `npm run journeys`: 148 checks over every journey but J-13, J-02, J-03 and J-09 partly, and the
  phase D and E sections (viewer build, mock TV; doc 04 §4.2.1).
- Thirty screens measured against Android's renders (doc 04 §4.1).
- `npm run smoke`: the probe's own checks (developer build).

Only a TV can show the following, and none of it is claimed yet: AVPlay, the real remote and which
keys each model offers (LIM-05), the TV keyboard (LIM-03), timing, and how the older Chromium draws.

## Rules these documents keep

A row is IDENTICAL only with journey evidence on a TV and, when visible, a screenshot comparison.
Unit tests, desktop journeys and code review make a row NOT TESTED, never IDENTICAL. Every platform
difference is in the limitation register with its alternatives, none adopted without approval.
