# Backlog

One list for all planned work. The working rules are in [CLAUDE.md](../CLAUDE.md#working-the-backlog). This repo is public: no private league matters here.

Item numbers are stable IDs, not priority order.

## In progress

Release 1: fix what is wrong. Built in this order: 1, 2, 3–5 (one branch), 7, 18a, 6, 8.

- **2. Teams page order.** Order each division by Madden tiebreakers, not PyPAT.
- **3. "In the hunt" for eliminated teams.** Show them as eliminated, on screen and in exports.
- **4. Path to the playoffs wording.** Use team names, with separate text for clinched, alive and eliminated.
- **5. Playoff probability sorting.** ">99%" must not sort above clinched.
- **7. Wild card games have no Elo predictions.**
- **18a. Record when playoff games finish**, for the league calendar. Must be live before the playoffs.
- **6. QB All-time selection** is lost when switching tabs.
- **8. Changelog** is out of date.

## Next

Release 2: playoff push. Aim to be live by about Jan 8, 2027.

- **9. Combined AFC and NFC export** on Picture and Probability, with a Conference column. Keep the single-conference exports.
- **14. Strength of schedule chart**, on Standings. SoS Played across, SoS Left up, team logos as points, dashed lines at the league average, and four labeled corners: hard all season, hard part ahead, hard part over, easy all season. Reuses the Efficiency Overview chart and today's SoS numbers. Only useful while games remain, so it ships before the regular season ends.
- **10. Elimination grid:** team logos grouped by division, four to a row, NFC on the left and AFC on the right, with seeds 1–7 under each logo. A red X replaces each seed the team can no longer get; a green check marks a seed it has clinched something better than. Seed 1 and seeds 1–4 can use today's No. 1 seed and division proofs; the other seeds need new ones. Speed-test first; never show a simulated 0% as an X.
- **11. Playoff scenarios for every team**, in one league-wide view. If time runs short it stays final-week only.
- **12. Playoff review:** a rehearsal on a local database set to wild card week, then a live check once the real matchups appear.

Then:

- **18. League calendar:** which week the league should be on, and on what dates, through the playoffs. Uses `playoff_odds_snapshots.computed_at` (exclude backfilled rows) plus the finish times from 18a, adjusted for games per week.

Release 3: Games hub.

- Replaces the Elo Matchup and Elo Games tabs. Each game shows its Elo prediction or result and a short team comparison; the week picker includes upcoming weeks. Clicking a game opens a detailed matchup page. Elo keeps Ratings and History.
- **Matchup preview** on the game page, also exported as one image: each offense beside the defense it faces, then the reverse, then special teams. Rows for all plays, per dropback and per rush, each with the value, league rank and heat color.
- **13. Actual wins vs expected wins chart**, on Standings. One bar per team, all 32, sorted from most over-performing to most under-performing, in team colors with logo, difference and "8.0 vs. 6.05". Expected wins add up each game's postgame win expectancy, which comes from the box score, not the final score (Luck already covers the final score). The same number appears on each game page.

## Later

- **15. More predictive Elo.** Needs new inputs, not more tuning. Test after the season; change the site only if it clearly beats log loss 0.5948 in most seasons.
- **16. Compare two teams that are not scheduled to play**, inside the Games hub.
- **17. Standout stats on team pages.**

## Inbox

New ideas land here and are sorted at each release.

## Done

- Playoff simulator (using Madden logic)
- Team overview page
- Add an icon
- Use back analysis to adjust Elo
- Game leverage page (playoffs, division, 1 seed)
- Fix PNG exports, add more PNG-only exports on the Teams page
- Make tooltips work on mobile
- Add more frequent syncs
- Make the admin page more useful
- 1. Red zone TD rate no longer counts long touchdowns as trips
