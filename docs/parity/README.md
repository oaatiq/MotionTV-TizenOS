# Android TV UX parity: phase A

The specification "100% Android TV UX and Navigation Parity" makes Android MotionTV's own source
the single source of truth for this app's screens, navigation and remote behaviour, and asks for
phase A (reverse engineering, parity matrix, limitations, plan) to be reviewed before major
implementation starts. These documents are phase A. **No app behaviour was changed in this phase.**

- Android source read: `oaatiq/FluxTV` at `69d97c83` (MotionTV is its `play` build), TV layout,
  read only.
- Tizen compared: this repository at `1a10f53`.

## Documents

| # | Document | Spec deliverables (§18) |
|---|---|---|
| 1 | [01-ANDROID-UX-REFERENCE.md](01-ANDROID-UX-REFERENCE.md) | 1 UX reference spec · 5 focus and navigation state diagrams · 6 Xtream journey · 7 M3U journey · 8 Live TV screen · 9 More panel · 10 settings and persistence |
| 2 | [02-PARITY-MATRIX.md](02-PARITY-MATRIX.md) | 2 parity matrix (147 rows) · 3 screen hierarchy comparison · 4 remote-control behaviour matrix |
| 3 | [03-GAPS-LIMITATIONS-ROADMAP.md](03-GAPS-LIMITATIONS-ROADMAP.md) | differences · 13 platform limitation register · decisions needed · 14 implementation roadmap |
| 4 | [04-JOURNEYS-AND-VALIDATION.md](04-JOURNEYS-AND-VALIDATION.md) | 11 screenshot comparison report (first pass) · 12 journey suite J-01..J-16 (definitions) · 15 final report gate |
| — | [screenshots/](screenshots) | side-by-side captures, Android left, Tizen right |
| — | [`dev/parity-shots.js`](../../dev/parity-shots.js) | re-renders the Tizen captures and measures the list |

Not yet producible, and why: the **executable** journey suite (deliverable 12) is defined but not
written: it drives screens that do not exist yet; the **final validation report** (15) comes after
phase F, on Samsung TVs. The screenshot report is a first pass: the Android captures available are
the Play listing's, from an older build (D-08).

## Where things stand

| | |
|---|---|
| Matrix rows | 147 |
| IDENTICAL | 0 (none has journey or TV evidence yet) |
| NOT TESTED (implemented, matches by code review) | 25 |
| PARTIAL | 22 |
| DIFFERENT | 30 |
| NOT IMPLEMENTED | 62 |
| PLATFORM BLOCKED | 8 (LIM-01, -05, -08, -09, -16; see the register) |

The picture's remote rules, zapping pace, recovery and the list's two-column navigation are already
ported from Android. The biggest differences: the app opens on the probe's developer menu; there is
no quick setup, no Android Settings, no saved playlists, no favorites, no More panel, no guide;
channel numbers are positions; CH± in the list pages instead of zapping.

## Decisions needed (from doc 03 §3.3)

D-01 phone setup on Tizen · D-02 TV guide on the TV · D-03 bundle Roboto · D-04 preferences that
cannot work on Tizen · D-05 Movies/Series out of scope · D-06 Updates wording · D-07 where the
probe's developer screens go · D-08 recapture the Android references from the baseline commit.

## Rules these documents keep

A row is IDENTICAL only with journey evidence on a TV and, when visible, a screenshot comparison.
Unit tests and code review make a row NOT TESTED, never IDENTICAL. Every platform difference is in
the limitation register with its alternatives, none adopted without approval.
