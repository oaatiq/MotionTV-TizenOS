# Where the parity work stopped (resume here)

Last updated: 15 Dec 2026, during phase C. Branch `claude/quirky-feynman-yi912u`, merged into
`main`.

## Done

- **Phase A.** The reference, the matrix, the gaps and the roadmap (`01`–`04` in this folder).
- **Phase B.** Viewer and developer builds, the app shell, the remote map, list focus, overlays and
  the Settings menu.
- **Phase C, part 1** (commit b812bb6, then the inflater commit on top of it):
  - Saved playlists, as Android keeps them (`src/app/playlists.ts`): several links and logins, one
    in use, and favorites per playlist. A one-time migration moves the single provider record in.
  - The lineup, as ChannelRepository builds it (`src/core/lineup.ts`, `src/core/sha1.ts`): stable
    identities, numbers kept, tvg-chno, moved servers and renumbering. The categories are Favorites,
    All channels, then the groups. OK held marks a favorite.
  - Settings › Playlists, as PlaylistsUi.kt shows it (`src/app/playlistsUi.ts`, with the flows in
    `src/app/playlistFlows.ts` and the words in `src/app/words.ts`). It covers:
    - the add tiles, the link form and the provider login;
    - the add status, Added with TV starting in 5 s, and the saved rows;
    - Use this playlist;
    - the playlist page: Refresh now, Rename, Change link or sign-in, Programme guide, Delete.
  - `src/core/inflate.ts`, a streaming gzip/DEFLATE unpacker for programme guides. It is checked
    against Node's zlib (`tests/inflate.test.js`, 9 tests). Nothing uses it yet.
- **Checks at this point:**
  - `npm test`: all pass (231).
  - `npm run journeys`: all checks pass.
  - `npm run smoke`: all checks pass (developer build, lab export, no script errors).

## Not done yet (phase C, task "TV guide per D-02", row IPTV-14)

Android sources to port: `app/src/main/java/com/fluxtv/app/data/guide/` (Guide.kt,
XmltvParser.kt, GuideRepository.kt) and `ui/AppViewModel.kt` (keepGuideCurrent, updateGuide,
constants near line 2100).

1. **`src/core/xmltv.ts`**: port XmltvParser and Guide.
   - Make it an incremental reader: `feed(text)` / `end()`, keeping only the wanted keys and the
     programmes in [now−3 h, now+36 h], titles only. Keep MAX_PROGRAMMES 250 000, tidy, the NAMED
     entities and parseTime.
   - Add idKeys, nameKeys, normalizeName and keysOf, plus nowAndNext (binary search with
     guideShiftMin).
   - Chromium 47 has no `\p{L}`/`\p{N}`/`\p{Mn}` in regexes. Hand-write the letter, number and mark
     tests, and use `String.prototype.normalize('NFKD')`. Java's `\s` is ASCII whitespace only.
   - A root element other than `<tv>`, or no XML at all, counts as broken off: "not a programme
     guide".
   - A start tag inside `<title>` or `<display-name>` breaks off, as nextText() throws.
   - Copy the substrings you keep (`(s + ' ').slice(0, -1)`). Otherwise V8's sliced strings pin
     every 64 KB chunk.
2. **The binary download** (in `src/app/guide.ts` or `platform/http.ts`):
   - Use `fetch()` with `response.body.getReader()` to stream. The probe measured no CORS barrier
     for fetch on the TV (PRODUCTION-READINESS §2.2).
   - Where that is missing, fall back to XHR with `responseType = 'arraybuffer'`, capped by
     progress events ("too large for this TV's memory").
   - Check for gzip on the first bytes (`isGzip`), then run `InflateStream` → `TextStream` (set
     `latin1` when the XML declaration names ISO-8859-1 or windows-1252) → the reader.
   - Do the work in slices of about 15 ms with `setTimeout(0)` between them.
3. **`src/app/guide.ts`**: port GuideRepository and keepGuideCurrent.
   - Sources: the playlist's own guideUrl if set, else the guide URLs it names (at most 3).
   - Fix `src/app/sources.ts` loadAccount. It passes `[]` as guideUrls. As XtreamClient does, it
     should pass `<server>/xmltv.php?username=…&password=…`.
   - Scheduling: start 20 s after the first channel plays, settle 2 s, check every hour, and treat
     12 h as the maximum age.
   - Use Android's problem texts (HTTP 401/403, 404/410, other errors, not a guide, could not open,
     too large).
   - Log to records without links.
   - Optional: keep the guide in IndexedDB, as Android keeps guide_cache.json. Otherwise, record it
     as a difference.
4. **GuideStatus on the playlist page** (`playlistsUi.ts`, the guide text). Use the exact texts of
   Android AdminScreen.kt GuideStatus, near line 745.
5. **The Xtream short EPG** (`get_short_epg`, base64 titles), as a complement, in
   `src/core/xtream.ts` with tests. It feeds the Now/Next banner in phase D.

## Then (task "tests, journeys, docs, commit")

- Copy the phase C journey screenshots (JPEG q82) to `docs/parity/screenshots/phase-c/`. Run
  `npm run journeys` first; it prints the folder.
- Update `02-PARITY-MATRIX.md`:
  - Rows: IPTV-01, 02, 05..14, 16, 17, UX-23, 25, 30, 36, 42, FOCUS-10, SET-01..03 and 17.
  - The journey table, J-02/J-03/J-12/J-16, as DJ (desktop journey). A DJ row is never more than
    NOT TESTED.
- Update `03`: GAP-04/05/06/12/13/19 and the LIM notes. Update the counts in `README.md`.
- Record these differences:
  - no phone tile (LIM-01);
  - no local file (LIM-10);
  - Films/Series chips and BothHint dropped, and "Live TV" for the login (D-05);
  - no "Let viewers switch playlists" (phase D);
  - no live account check on the playlist page (the saved note shows instead);
  - no appear-delay on the progress line;
  - the link field label without "or file path".
- Commit and push the branch. Ask before pushing to main. Then report and ask before phase D.

## Rules to keep (spec §17 and the session)

- The Android repo is read only.
- Never commit `app/config.local.json`.
- No credentials in logs or exports.
- No model names in commits or docs.
- No status is IDENTICAL without a TV journey and a screenshot.
