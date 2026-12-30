# Backlog

One list for all planned work. The working rules are in [CLAUDE.md](../CLAUDE.md#working-the-backlog). This repo is public: no private league matters here.

Item numbers are stable IDs, not priority order.

## In progress

Release 1: fix what is wrong. Built in this order: 1, 2, 3–5 (one branch), 7, 18a, 6, 8.

- **1. Red zone stats.** Touchdowns scored from outside the 20 are counted as red zone trips, so the TD rate is too low.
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
- **10. Elimination grid:** teams by seeds 1–7. Red X for a seed the team can no longer get, green check for a better one clinched. Needs per-seed proofs; speed-test first; never show a simulated 0% as an X.
- **11. Playoff scenarios for every team**, in one league-wide view. If time runs short it stays final-week only.
- **12. Playoff review:** a rehearsal on a local database set to wild card week, then a live check once the real matchups appear.

Then:

- **18. League calendar:** which week the league should be on, and on what dates, through the playoffs. Uses `playoff_odds_snapshots.computed_at` (exclude backfilled rows) plus the finish times from 18a, adjusted for games per week.

Release 3: Games hub.

- Replaces the Elo Matchup and Elo Games tabs. Each game shows its Elo prediction or result and a short team comparison; the week picker includes upcoming weeks. Clicking a game opens a detailed matchup page. Elo keeps Ratings and History.
- **13. Postgame win expectancy vs expectations chart**, on the game page. Decide first: final score or box score.

## Later

- **14. Strength of schedule chart:** games played against games left, one dot per team.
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
