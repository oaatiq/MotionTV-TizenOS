# Where the parity work stands (resume here)

Last updated: 15 Dec 2026, at the end of phase C. Work branch: `claude/quirky-feynman-yi912u`.

## Done

- **Phase A.** The reference, the matrix, the gaps and the roadmap (`01`–`04` in this folder).
- **Phase B.** Viewer and developer builds, the app shell, the remote map, list focus, overlays and
  the Settings menu.
- **Phase C** (IPTV sources). The full list is in [README.md](README.md) under "Phase C: what changed".
  - Saved playlists and Android's lineup.
  - Settings › Playlists, with its add flows and the playlist page.
  - The programme guide per D-02:
    - `src/core/xmltv.ts`, `src/core/inflate.ts` and `src/app/guide.ts`;
    - the account's short EPG is read by `readShortEpg` in `src/core/xtream.ts`.
  - The matrix, the gaps (§3.1.2), the limitation notes, the journey table, and the screenshots in
    `screenshots/phase-c/`.

## Next: phase D (Live TV UI and Settings screens), after the owner approves

The scope is roadmap §3.4 "Phase D" in `03-GAPS-LIMITATIONS-ROADMAP.md`. These Phase D items depend
on Phase C:

- Now/Next in the banner and programme lines in the list:
  - use `currentGuide().nowAndNext(entry, Date.now())` from `src/app/guide.ts`;
  - for a channel the XMLTV guide lacks, fall back to `readShortEpg` / `shortEpgUrl` /
    `streamIdOf` from `src/core/xtream.ts`, fetched on demand;
  - the banner stays longer when it has a guide (Android BANNER_WITH_GUIDE_MS 7 s vs 4.5 s).
- More (§1.6), with its gap cards (MoreGuide.kt `guideReadiness`).
- The quick setup (WELCOME/CHOOSE/LINK/SIGN_IN/All set), reusing `playlistFlows.ts`.
- Preferences: "Show only favorite channels" (the `favoritesOnly` field exists), the refresh
  interval (6 / 12 / 24 h), "When MotionTV opens", the text size and "What is on in the list".
- "Let viewers switch playlists"; the live account check on the playlist page; the two search texts
  for empty categories.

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
