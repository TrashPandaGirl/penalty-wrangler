# Waiting on the user

- [x] User shares the CRG Scoreboard software and the WFTDA StatsBook (to understand the whole workflow; decides the export format)

# Roster board prototype (from /ux-critique, 2026-11-28)

Goal: put the empty lower half of each team panel to work and cut one tap per penalty.

- [x] Roster board per team: every skater is a large tile showing penalty count + 4/5/6/7 escalation border; fouled-out tiles disabled
- [x] Tap a tile → code sheet opens directly for that skater (replaces "+ LOG PENALTY" → pick skater → pick code)
- [x] Code sheet: large 5-column code grid, labels ≥11px, tap backdrop or Cancel to close
- [x] "This Jam" list → one-line chip strip at the panel bottom; tap a chip → same code sheet in edit mode
- [x] Tile shows a team-colour dot when the skater has a penalty in the current jam
- [x] Bottom jam bar: jam-end buttons + full-width primary "Next Jam →"
- [x] Top bar keeps P/J, tabs, Undo, Period 2/End Game — Period 2/End Game now asks for confirmation
- [x] Verify in browser at iPad landscape (1180×820) and portrait (820×1180): log, edit, undo, next jam, jam report, Jams tab, period confirm

# Halftime report + colours + .gitignore (2026-11-28)

- [x] .gitignore (node_modules/, .DS_Store); untrack node_modules (stays on disk)
- [x] Penalty levels by weight, not just hue: 4 yellow tint · 5 orange tint + heavy border · 6 solid red · 7 faded FOUL OUT
- [x] "Period 2 →" becomes "End Period 1": no confirm, opens a reversible halftime screen (persisted)
- [x] End Period 1 finalises the current jam (auto end) if it has data, like Next Jam
- [x] Halftime screen: tabs Skaters | Jams; "← Period 1" to go back; full-width "Start Period 2 →" where Next Jam sits
- [x] Shared SkaterBreakdown (per-skater cards: count, codes with P/J) used by halftime and the review's By Skater
- [x] Foul-out watch row at halftime: skaters at 4+ per team, highest first, in their level colours
- [x] Verify: halftime counts, back to P1, start P2, reload at halftime, review By Skater unchanged in content

# Audit Mediums — report + Jams tab (2026-11-28)

- [x] Extract `SkaterGrid` — tiles with (number, count, warning ramp, FO, this-jam dot) — used by the roster board and the Jams-tab add sheet
- [x] Jams-tab "+ Add Penalty": sheet mirroring the wrangle layout (both teams' tiles side by side, no team toggle) → tap tile → CodeSheet
- [x] Jams-tab "Edit": opens CodeSheet in edit mode (with Remove) instead of the inline 8px grid; CodeGrid then only has the large variant
- [x] Jam report: no backdrop, compact card (one summary row + penalty chips) anchored above the This-Jam strips; board stays tappable; auto-dismiss 20s / Dismiss
- [x] Verify: log a lineup penalty while the report is up; add + edit + remove in Jams tab; landscape + portrait; no console errors

# Audit Mediums — quick batch (2026-11-28)

- [x] Top bar: tabs, Undo, Period 2/End Game min-height 44px, 13px text
- [x] One shared `parseRoster` (setup + roster editor) that drops duplicates ("007" and "7" stay distinct)
- [x] Contrast: warning ramp 4 #854d0e / 5 #b45309 / 6 #c2410c / 7 #b91c1c; accent #d97706 → #b45309; penalty code letters in primary text colour; old add-panel 1–3 count text off #fbbf24
- [x] iPad status bar: viewport-fit=cover; status-bar-style black-translucent → default (light app: white status text was invisible); top safe-area padding on game/setup/review headers
- [x] Verify: top-bar heights measured, duplicate roster collapses, colours applied, no console errors

# Audit Highs (2026-11-28)

- [x] Wrong skater: "Remove" in the in-game edit sheet (tap a This-Jam chip) — then tap the right tile to re-log. No confirm (experts; re-logging is 2 taps)
- [x] Wrong skater in an earlier jam: "Remove" in the Jams-tab penalty edit area (only visible while editing, so it can't be hit by accident)
- [x] New Game: confirm only if the game hasn't been exported; `exported` flag persisted, cleared per game
- [x] Verify: remove in current jam updates tile count + strip; remove in past jam updates counts; New Game asks before export, not after; flag survives reload

# Survive a reload (2026-11-28)

- [x] `usePersisted(key, initial)` hook: useState backed by localStorage (JSON), falls back to initial on missing/corrupt data
- [x] App: screen, gameData, finalJams, finalTeams persisted
- [x] GameScreen: teams, period, jam, jams persisted (transient UI — sheet, jam report, tab — is not)
- [x] Start Game clears the previous game's live keys; End Game clears live keys (review keeps final data); New Game clears everything
- [x] Verify: reload mid-game keeps P/J, penalties, lead flags, colours; reload on review keeps review; New Game → clean setup; new game doesn't inherit old jams
