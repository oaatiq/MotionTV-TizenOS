# Where the parity work stands (resume here)

Last updated: 15 Dec 2026, in phase D (D4 in progress). Work branch: `claude/quirky-feynman-yi912u`.
`main` has phases A–C and D1–D3 (commit 1929a88: all unit tests, journeys and smoke pass).

## Done

- **Phase A.** The reference, the matrix, the gaps and the roadmap (`01`–`04` in this folder).
- **Phase B.** Viewer and developer builds, the app shell, the remote map, list focus, overlays and
  the Settings menu.
- **Phase C** (IPTV sources). The full list is in [README.md](README.md) under "Phase C: what changed".
- **Phase D1–D2** (commit c926034). The list's rows (programme lines, ▶, ★, logo, badge), Find a
  channel, More with its gap cards, the banner's Now and Next, the clock card.
- **Phase D3** (commit 1929a88). Settings in Android's order with the PIN gate, Channels & favorites,
  Preferences (TvSettingsList), Choose the channel MotionTV opens on, Diagnostics, and the text size
  (`src/app/textScale.ts`). Favorites-only lineup and start channel in `src/core/startChannel.ts`,
  ported with Android's tests.

## In progress: D4, the quick setup (Android's WelcomeScreen)

Committed on the branch as work in progress, not on `main`:

- `src/app/welcome.ts`: CHOOSE, SIGN_IN, LINK, Loading, All set, Not added, the step header and the
  5 s count to TV. No START page and no "Use my phone instead" (D-01, LIM-01): CHOOSE is the first
  page and its Back leaves MotionTV. Cards and All set say live TV only (D-05).
- `src/app/shell.ts`: a first start with no playlist and no PIN opens the quick setup
  (`welcomeFits`); with a PIN, Settings on Playlists; Back from Settings with still no playlist
  returns to the quick setup; "More options in Settings" opens Settings.
- `src/app/form.ts`: fields and buttons take an icon, and the focused part carries `id="mtv-focus"`.
- CSS: the `.mtv-ws*` rules at the end of `app/css/app.css`.

Still to do for D4:
1. `tests/settingsShell.test.js`: the first three tests assume Settings opens on a first start;
   change them to the quick setup (and to a PIN for Settings first). Add `tests/welcome.test.js`.
2. `dev/journeys.js`: journeys that start with no playlist expect Settings on Playlists; go through
   the quick setup (UX-04..10) or "More options in Settings". Add screenshots tizen-D12.. of each page.
3. Run `npm test`, `npm run journeys`, `npm run smoke`; look at the screenshots.

## Then D5

- Screenshots into `screenshots/phase-d/`.
- Matrix rows UX-03..14, UX-20..46, SET-*, PLAY-09/12, NAV, with the gaps and limitations.
- New LIM-17: a return from the TV's Home counts as opening, for "Opens on".
- To record as differences or limitations:
  - Diagnostics: no sound decoder or output, bandwidth, buffered, dropped frames or recoveries;
    its figures come from the last tune record.
  - Preferences: no maximum quality (LIM-07), no Even volume or Match refresh rate (D-04).
  - PlaceNames is an approximation; the marquee (UX-33).
  - The Playlists chooser and "Let viewers switch playlists" are not done.
- README and this note; push the branch; ask before pushing to `main`.

Open items that need the test TV (phase F):
- the D-01 phone-setup spikes;
- LIM-05 (keys), LIM-13 (Back and certification) and LIM-14 (standby);
- the guide's memory and time gate on the lowest-memory TV;
- whether `fetch` streams on each model year.

## Rules to keep (spec §17 and the session)

- The Android repo (`oaatiq/FluxTV`, read at `69d97c83`) is read only.
- Never commit `app/config.local.json`.
- No credentials in logs or exports.
- No model names in commits or docs.
- No status is IDENTICAL without a TV journey and a screenshot.
- Ask before pushing to `main`.
