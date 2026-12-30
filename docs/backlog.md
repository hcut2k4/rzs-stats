# Backlog

One list for all planned work. The working rules are in [CLAUDE.md](../CLAUDE.md#working-the-backlog). This repo is public: no private league matters here.

Item numbers are stable IDs, not priority order.

## In progress

Nothing right now. Release 1 is finished.

## Next

Release 2: playoff push. Aim to be live by about Jan 8, 2027.

- **9. Combined AFC and NFC export** on Picture and Probability, with a Conference column. Keep the single-conference exports.
- **14. Strength of schedule chart**, on Standings. SoS Played across, SoS Left up, team logos as points, dashed lines at the league average, and four labeled corners: hard all season, hard part ahead, hard part over, easy all season. Has the same current-season / previous-season switch as the Standings table, with the same default (previous season through Week 9, current from Week 10) and the same rule for hiding it; the chart and its PNG say which is in use. Reuses the Efficiency Overview chart and today's SoS numbers. Only useful while games remain, so it ships before the regular season ends.
- **10. Elimination grid:** team logos grouped by division, four to a row, NFC on the left and AFC on the right, with seeds 1–7 under each logo. A red X replaces each seed the team can no longer get; a green check marks a seed it has clinched something better than. Seed 1 and seeds 1–4 can use today's No. 1 seed and division proofs; the other seeds need new ones. Speed-test first; never show a simulated 0% as an X.
- **11. Playoff scenarios for every team**, in one league-wide view. If time runs short it stays final-week only.
- **12. Playoff review:** a rehearsal on a local database set to wild card week, then a live check once the real matchups appear.

Then:

- **18. League calendar:** which week the league should be on, and on what dates, through the playoffs. Uses `playoff_odds_snapshots.computed_at` (exclude backfilled rows) plus the finish times from 18a, adjusted for games per week.

Release 3: Games hub.

- Replaces the Elo Matchup and Elo Games tabs. Each game shows its Elo prediction or result and a short team comparison; the week picker includes upcoming weeks. Clicking a game opens a detailed matchup page. Elo keeps Ratings and History.
- **Matchup preview** on the game page, also exported as one image: each offense beside the defense it faces, then the reverse, each cell with value, league rank and heat color. Stats were chosen by what predicted results in this league ([Statistics](statistics.md#what-predicts-results-in-this-league)), adjusted for opponent strength, over the whole season rather than recent weeks:
  - Overall: points per drive, series success %, TANY/A. Passing: ANY/A. Turnovers per drive.
  - Pass disruption: deflections plus interceptions per pass attempt.
  - Rushing: touchdown-and-fumble-adjusted yards per carry and 20+ yard run rate, labeled as weak predictors (no rushing stat predicts much here).
  - Not used: yards per carry, broken tackles, yards after contact, sack rate, drops, penalties.
  - Special teams (net punting, touchbacks, field goals) predicted nothing; show only as a labeled side note, or leave out.
  - Needs completions, passing yards, rushing yards, 20+ yard runs, deflections and defensive interceptions stored per team, then a re-sync of past seasons.
- **13. Actual wins vs expected wins chart**, on Standings. One bar per team, all 32, sorted from most over-performing to most under-performing, in team colors with logo, difference and "8.0 vs. 6.05". Expected wins add up each game's postgame win expectancy, which comes from the box score, not the final score (Luck already covers the final score). The same number appears on each game page.

**19. Played games only.** A site-wide switch that leaves simulated games out, plus analysis only this split makes possible. Not in a release yet; it touches most calculations.

- **Why:** we can now tell the two apart ([Statistics](statistics.md)). 120 of 947 games so far were simulated, spread very unevenly: most team-seasons have 0 to 2, a few have 8 to 10. They also play differently: about 18% more passing yards and half the interceptions (0.6 a team against 1.3), so they flatter quarterbacks.
- **The switch:** one control in the header, "All games" (default) or "Played only". It is kept in the page link, so shared links and exports show the same thing, and every export says which was used. Pages it cannot affect say so instead of quietly ignoring it.
- **What it changes:** PyPAT, Luck, SoS, Elo, QB stats, efficiency and team profiles.
- **What it never changes:** the official record, seeds, tiebreakers, clinch marks and everything on the Playoffs page, including saved odds history. Simulated games count in the league. Standings can show the played-only record beside the real one.
- **Small samples:** always show how many games are left, and grey out a team or QB with too few. Leave them out of ranks, percentiles, color scales and league averages, as unqualified QBs are today. QB minimums scale with played games.

Build in this order, each useful on its own:

1. **Mark the games.** Store played, simulated or unknown on the game itself, worked out from `catchesAllowed`, with an admin override. Use new columns: every sync overwrites the current `simmed` column with NeonSportz's flag, and games sync before box scores do. Fix the Games page first: its SIM badge and "Simmed" export column read NeonSportz's flag, so they say "No" for every game.
2. **Splits, no switch yet.** A small "played / simulated" line on team pages and QB pages: record, points per drive, TANY/A.
3. **The switch** for QB, efficiency, standings, trends, Home and team profiles. QB rows need a link to their game. Luck and SoS use one scope throughout: played wins against played PyPAT, opponents rated on played games. Cache keys gain the scope; compute the played-only version on first request rather than warming both.
4. **Elo and predictions.** Ratings carry across seasons, so played-only needs its own full history. Backtest first: skip simulated games, count them at reduced weight, or keep as is. Change the default only if it clearly beats today's log loss. Early sign: the team with the better season so far wins 65% of both kinds.

Ideas to try once games are marked:

- **Owner boost.** A simulation knows only the roster; a played game adds the person holding the controller. Rate each team both ways and the gap is what the owner adds. Needs several seasons per owner, and owner changes handled.
- **Helped or hurt by the sim.** Wins gained or lost in simulated games against what Elo expected, as a season-long league table.
- **What if nobody had simmed?** Replay simulated games as Elo predictions and compare the standings with the real ones. Clearly labeled as a what-if.
- **Likely to be simulated.** Some teams have far more simulated games than others. Flag their upcoming games and show the prediction for both cases.

## Later

- **15. More predictive Elo.** Needs new inputs, not more tuning. Test after the season; change the site only if it clearly beats log loss 0.5948 in most seasons.
- **16. Compare two teams that are not scheduled to play**, inside the Games hub.
- **17. Standout stats on team pages.**

## Inbox

New ideas land here and are sorted at each release.

- NeonSportz sometimes changes a player's roster ID in old seasons (seen in Season 103). A full QB re-sync would then split one quarterback's all-time record in two. Match returning QBs by name and team, or keep the first ID.
- The Super Bowl is a neutral site, but game predictions would give the listed home team home-field advantage. No effect while the Elo home advantage setting is 0.
- Between the first and third wild card game appearing in a conference, the picture can already show an actual matchup that the clinch marks do not reflect. Check whether NeonSportz ever posts them separately.
- The live Elo margin cap setting is 21, but the docs and changelog say 28. Decide which is right.

## Done

- Release 1 reviewed before deploy; judgment calls are in [Release 1 decisions](release-1-decisions.md) (Dec 30, 2026)
- Season 103 efficiency numbers: NeonSportz has lost many player lines, so drive numbers are blank for that season and per-play numbers skip incomplete games (Dec 30, 2026)
- Playoff simulator (using Madden logic)
- Team overview page
- Add an icon
- Use back analysis to adjust Elo
- Game leverage page (playoffs, division, 1 seed)
- Fix PNG exports, add more PNG-only exports on the Teams page
- Make tooltips work on mobile
- Add more frequent syncs
- Make the admin page more useful
- 1. Red zone TD rate no longer counts long touchdowns as trips; simulated games, which needed no correction, are left alone (Dec 30, 2026)
- 2. Teams page ranks each division by Madden tiebreakers
- 3. Eliminated teams are labeled Eliminated, not "In the hunt"
- 4. Path to the playoffs uses team names and matches clinched, alive or eliminated
- 5. A simulated ">99%" no longer sorts above a clinched team
- 7. Unplayed playoff games get Elo predictions
- 18a. Game finish times are recorded from now on, for the league calendar
- 6. QB All-time selection is kept when switching tabs
- 8. Changelog is up to date and grouped by release date
