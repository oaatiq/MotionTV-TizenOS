# Where the parity work stands (resume here)

Last updated: 15 Dec 2026, after phase D (D1–D5 done). Work branch: `claude/quirky-feynman-yi912u`.
`main` has phases A–D: 273 unit tests, 121 journey checks and the smoke run pass.

## Done

- **Phase A.** The reference, the matrix, the gaps and the roadmap (`01`–`04` in this folder).
- **Phase B.** Viewer and developer builds, the app shell, the remote map, list focus, overlays and
  the Settings menu.
- **Phase C** (IPTV sources). The full list is in [README.md](README.md) under "Phase C: what changed".
- **Phase D** (Android's screens). The full list is in [README.md](README.md) under "Phase D: what
  changed":
  - D1–D2 (commit c926034): the list's rows, Find a channel, More with its gap cards, the banner's
    Now and Next, the clock card;
  - D3 (commit 1929a88): the Settings sections, the PIN gate, the text size;
  - D4 (commit 29a80cc): the quick setup (`src/app/welcome.ts`), with no START or PHONE page (D-01,
    LIM-01), so CHOOSE is the first page and its Back leaves MotionTV;
  - D5: the matrix (110 NOT TESTED, 20 PARTIAL, 1 DIFFERENT, 9 NOT IMPLEMENTED, 7 PLATFORM BLOCKED),
    doc 03 (§3.1.3, LIM-17, phase D status), doc 04 (journeys after phase D, the captures table),
    screenshots in `screenshots/phase-d/`, and the Settings clock in the TV's 12- or 24-hour time.

## Next

Phase D leftovers (in the matrix as NOT IMPLEMENTED or PARTIAL), none needing a TV:
- the Playlists chooser and "Let viewers switch playlists" (UX-47, IPTV-18, NAV-30);
- the marquee for long names and programme titles (UX-33);
- the list header's connection badge (UX-21). Android: `ChannelListOverlay.kt` 456–459 draws
  `ConnectionBadge(connection, background = FluxSurfaceVariant)` under the header (12 dp gap; padding
  20 × 12 dp, radius 12 dp, icon 32 dp, label 22 sp SemiBold; `StreamNotices.kt` 228), and the
  columns below shrink to fit. Tizen: the words are `view.notice` (`playback.ts`), shown today only
  over the picture (`live.ts`, the top-right corner); `.mtv-body` is fixed at top 166 px and height
  779 px, so the body and `listLayout()`'s heights must move down with the badge;
- the short EPG for a channel the guide lacks (D-02 b; `readShortEpg` exists, unused).

Phase E (visual refinement), which needs the Android references first:
- recapture them on the Play AVD from `69d97c83` (D-08, the recapture list in doc 04 §4.1);
- bundle Roboto after measuring its size (D-03, UX-50);
- measure each screen against its capture and fix.

Phase F, on the test TVs:
- J-01..J-16 with the remote, then the final report (doc 04 §4.3);
- the D-01 phone-setup spikes;
- LIM-05 (keys), LIM-13 (Back and certification), LIM-14 (standby), LIM-17 (Opens on);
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
