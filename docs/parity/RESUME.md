# Where the parity work stands (resume here)

Last updated: 15 Dec 2026, after phase D (D1–D5 done). Work branch: `claude/quirky-feynman-yi912u`.
`main` has phases A–D: 311 unit tests, 137 journey checks and the smoke run pass.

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
  - D5: the matrix (now 111 NOT TESTED, 19 PARTIAL, 1 DIFFERENT, 9 NOT IMPLEMENTED, 7 PLATFORM BLOCKED),
    doc 03 (§3.1.3, LIM-17, phase D status), doc 04 (journeys after phase D, the captures table),
    screenshots in `screenshots/phase-d/`, and the Settings clock in the TV's 12- or 24-hour time;
  - after D5: the connection badge under the list's title (UX-21, tizen-D17), and the release
    workflow (`.github/workflows/release-wgt.yml`, `tools/ci-package.sh`) that builds both `.wgt`
    packages on GitHub and publishes them for testers.
  - the times shown follow the TV's own time zone (`tizen.time`), not the web engine's, and rules
    newer than the TV's data win over it: Morocco has been on GMT since 20 September 2026, which a
    tester in Casablanca saw as GMT+1 (LIM-18, `src/platform/timeFormat.ts` `tvTime`, `NEWER_RULES`);
    the "Started" record and the developer build's device facts give the zone and its offsets;
  - the exact time, checked on the internet (`src/app/netTime.ts`): the World Time API by the TV's
    zone (by its address when the zone names no place), Cloudflare's trace for the moment alone,
    the TV's own until then. Still to confirm on a TV: that the services answer a packaged app;
  - the Playlists chooser on the rail and "Let viewers switch playlists" in Settings › Playlists
    (UX-47, IPTV-18, NAV-30, tizen-D18);
  - the focused row's cut name and programme slide once the row is rested on, with Android's
    timings, sizes and fades, from the right for Arabic or Hebrew (UX-33, `src/app/slide.ts`,
    tizen-D19; the matrix now 116 NOT TESTED, 18 PARTIAL, 1 DIFFERENT, 5 NOT IMPLEMENTED,
    7 PLATFORM BLOCKED);
  - the account's short guide (get_short_epg) in the banner and More, for an Xtream channel the TV
    guide has nothing on now for (D-02 b, `src/app/shortGuide.ts`, tizen-D20). Phase D is done in
    code, but for START (D-01, which needs the TV).

## Next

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
