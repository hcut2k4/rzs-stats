# Win expectancy: decisions made without review

Judgment calls made while building the post-game win expectancy and its two charts. Each is open to reversal.

1. **Weights refit on current data.** The planning test used 784 played games and gave 0.264 / 12.399 / -0.740. After re-downloading, 793 games give 0.270 / 12.253 / -0.745. The build uses the new fit, rounded to 0.27, 12.25 and -0.745. Held-out accuracy is unchanged (85.4%). Refit with `research/win-expectancy/fit.py` after each season.
2. **Season chart counts only games with usable box scores.** Actual wins and expected wins use the same games, so the difference is fair. Today every completed game has stats, so this changes nothing; if a game ever lacks them, the chart says how many were left out.
3. **Ties** count as half a win for actual wins and are labeled Tie on the weekly chart.
4. **Weekly chart order and layout.** Games sort from the most deserved win to the least; games won by the team that played worse sit below a dashed line in a shaded section, as in the example image.
5. **Simulated games count in both charts** (they are in the standings), and are marked SIM on the weekly chart and in its exports. The marker is worked out from `catchesAllowed` when games are read, the same rule Efficiency uses, which also fixes the Games page SIM badge and Simmed export. A game whose box scores have not synced yet reads as played until they arrive; the `games` cache is cleared at that moment.
6. **Weekly chart for playoff weeks and ties.** Playoff weeks use the same chart (Wild Card, Divisional and so on). A tie draws a neutral grey bar with the home team on the right and sorts at 50%.
7. **Tab links:** `/games?tab=deserved` and `/standings?tab=expected`.
8. **Single-game view** is a detail panel opened by selecting a bar (tap or click), not a separate page. It carries the same numbers as the export columns, so exports match the screen. A full game page belongs to the Games hub release.
9. **Plain-English sentence** in the detail panel names what the favorite did better and what the underdog did better. My first version quoted only first downs and turnovers and could read as contradicting the result (a team ahead on first downs still being the underdog); I rewrote it after seeing it on real data.
10. **Season chart on a season in progress** counts only games played so far; the subtitle says which weeks are covered ("Weeks 1–7").
11. **Season chart teams with no counted games** still get a row (0.0 vs. 0.00) so all 32 teams always appear.

## Independent review (Gemini 4 Neon, read-only)

The reviewer had the requirements and the diff, not my conclusions. It checked the formula and the fixture, null handling, bar geometry and sorting, ties, the league-wide zero sum, the 400 for numeric stages, playoff weeks, JOIN FETCH, the simulated rule, cache eviction and warming, title attributes, export registration, and the About and changelog copy, and found nothing wrong in those.

- **Accepted:** the AI export's API conventions text did not list `/api/win-expectancy` (named stage, required season) or its link list. Added, with a test.
- **Accepted:** a difference such as -0.002 printed as "-0.00". It now prints "0.00". Regression test added.
- **Declined:** adding the callout and axis labels to the export parity checks. They are fixed labels, not data; I checked them in the downloaded PNGs on real data instead. A deleted callout would not be caught by a test, which I judged not worth the extra test plumbing.

## Checks run

- Backend: full suite, 614 tests passed (1 benchmark skipped as before).
- Frontend: full suite, 70 files, 915 tests passed before the review fixes; re-run before shipping (see below).
- Browser, real league data (Season 106 through Week 7): both tabs at 1280px and 390px, light and dark; the single-game panel; both PNG exports downloaded and read.
