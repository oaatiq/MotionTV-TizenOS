# Android TV UX parity

The specification "100% Android TV UX and Navigation Parity" makes Android MotionTV's own source
the single source of truth for this app's screens, navigation and remote behaviour. Phase A
(reverse engineering, parity matrix, limitations, plan) was reviewed and decisions D-01..D-08 were
approved as recommended. Phases B (app shell and navigation) and C (IPTV sources) are done and
checked on the desktop. Neither has been run on a TV.

- Android source read: `oaatiq/FluxTV` at `69d97c83` (MotionTV is its `play` build), TV layout,
  read only.
- Tizen compared: this repository at `1a10f53` (phase A), then as changed by phases B and C.

## Documents

| # | Document | Spec deliverables (§18) |
|---|---|---|
| 1 | [01-ANDROID-UX-REFERENCE.md](01-ANDROID-UX-REFERENCE.md) | 1 UX reference spec · 5 focus and navigation state diagrams · 6 Xtream journey · 7 M3U journey · 8 Live TV screen · 9 More panel · 10 settings and persistence |
| 2 | [02-PARITY-MATRIX.md](02-PARITY-MATRIX.md) | 2 parity matrix (147 rows) · 3 screen hierarchy comparison · 4 remote-control behaviour matrix |
| 3 | [03-GAPS-LIMITATIONS-ROADMAP.md](03-GAPS-LIMITATIONS-ROADMAP.md) | differences · 13 platform limitation register · decisions · 14 implementation roadmap |
| 4 | [04-JOURNEYS-AND-VALIDATION.md](04-JOURNEYS-AND-VALIDATION.md) | 11 screenshot comparison report · 12 journey suite J-01..J-16 · 15 final report gate |
| — | [screenshots/](screenshots) | phase A side-by-side captures (Android left, Tizen right); [screenshots/phase-b/](screenshots/phase-b) and [screenshots/phase-c/](screenshots/phase-c) the viewer build's screens after phases B and C |
| — | [`dev/journeys.js`](../../dev/journeys.js) | the journeys that run without a TV (`npm run journeys`: viewer build, mock TV, 38 checks) |
| — | [`dev/parity-shots.js`](../../dev/parity-shots.js) | re-renders the phase A Tizen captures and measures the list (developer build) |

Not yet producible, and why: journeys on a Samsung TV, and with them the final report (deliverable
15), which comes after phase F on the test TVs; a screenshot comparison against Android captures of
the baseline commit, because they are still to be recaptured on the Play AVD (D-08).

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
  keeps it; the playlist page says how it stands. The account's short EPG is read for phase D.

Not in phase C, as planned: the quick setup, Now/Next in the banner and the list, More, "Let viewers
switch playlists", "Show only favorite channels" and the other Preferences (phase D). Recorded
differences: no phone tile (LIM-01), no local file (LIM-10), the login tile's "Live TV" without
Films/Series (D-05), no saved guide after a restart, no live account check on the playlist page.

## Where things stand

| | Phase A | After phase B | After phase C |
|---|---|---|---|
| Matrix rows | 147 | 147 | 147 |
| IDENTICAL | 0 | 0 | 0 (no journey has been run on a TV) |
| NOT TESTED (implemented, matches by code review; desktop journey where one exists) | 25 | 51 | 66 |
| PARTIAL | 22 | 25 | 28 |
| DIFFERENT | 30 | 13 | 5 |
| NOT IMPLEMENTED | 62 | 51 | 41 |
| PLATFORM BLOCKED | 8 | 7 | 7 (LIM-01, -08, -09, -16; see the register) |

Remote-control matrix (doc 02 §2.3): 19 of 23 key/context pairs now behave as on Android, in code
and in the desktop journeys. None has been pressed on a Samsung TV yet.

Phase B evidence:

- `npm test`: 192 unit tests.
- `npm run journeys`: 38 checks over J-01, J-04..J-08, J-10, J-11, J-14 and the interim J-16
  (viewer build, mock TV).
- `npm run smoke`: the probe's own checks (developer build).

Only a TV can show the following, and none of it is claimed yet: AVPlay, the real remote and which
keys each model offers (LIM-05), the TV keyboard (LIM-03), timing, and how the older Chromium draws.

## Rules these documents keep

A row is IDENTICAL only with journey evidence on a TV and, when visible, a screenshot comparison.
Unit tests, desktop journeys and code review make a row NOT TESTED, never IDENTICAL. Every platform
difference is in the limitation register with its alternatives, none adopted without approval.
