# Where the parity work stands (resume here)

Last updated: 15 Dec 2026, in phase D (D1–D4 done, D5 next). Work branch: `claude/quirky-feynman-yi912u`.
`main` has phases A–C and D1–D4: 273 unit tests, the journeys and the smoke run pass.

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
- **Phase D4.** The quick setup, as Android's WelcomeScreen (`src/app/welcome.ts`):
  - pages CHOOSE, SIGN_IN, LINK, Loading, All set, and the Not added card, under the step header;
    TV starts 5 s after All set;
  - there is no START page and no "Use my phone instead" (D-01, LIM-01), so CHOOSE is the first page
    and its Back leaves MotionTV;
  - the cards and All set say live TV only (D-05).
  - `src/app/shell.ts`: a first start with no playlist and no PIN opens the quick setup
    (`welcomeFits`). With a PIN, Settings opens on Playlists. Back from Settings with still no
    playlist returns to the quick setup.
  - Tests: `tests/welcome.test.js` and `tests/settingsShell.test.js`. Journeys J-01 and J-16 now go
    through the quick setup (screenshots tizen-D12..D16).

## Next: D5

- Screenshots into `screenshots/phase-d/`.
- Matrix rows UX-03..14, UX-20..46, SET-*, PLAY-09/12, NAV, with the gaps and limitations.
- New LIM-17: a return from the TV's Home counts as opening, for "Opens on".
- To record as differences or limitations:
  - Diagnostics: no sound decoder or output, bandwidth, buffered, dropped frames or recoveries;
    its figures come from the last tune record.
  - Preferences: no maximum quality (LIM-07), no Even volume or Match refresh rate (D-04).
  - PlaceNames is an approximation; the marquee (UX-33).
  - The Playlists chooser and "Let viewers switch playlists" are not done.
- README and this note; push the branch and `main` (the owner asked for finished work on `main`).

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
- Finished, tested work goes straight to `main` (the owner's standing ask); work in progress stays
  on the branch.
