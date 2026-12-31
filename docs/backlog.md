# Backlog

One list for all planned work. The working rules are in [CLAUDE.md](../CLAUDE.md#working-the-backlog). This repo is public: no private league matters here.

Item numbers are stable IDs, not priority order.

## In progress

Nothing is being built right now. Release 2 is mostly live: items 9, 10 and 14, the playoff view, live title chances and the rebuilt Path to the playoffs page. Left in Release 2: item 11 (not started) and the live check in item 12.

## Next

Release 2: playoff push. Aim to be live by about Jan 8, 2027.

- **11. Playoff scenarios for every team**, in one league-wide view, and possibly starting before the final week. Each team's own Path page already covers its situation all season, with exact scenarios in the final week; this would put every team in one place. If time runs short it stays final-week only.
- **12. Playoff review:** the local rehearsal with Season 105 results is done; still owed are two live checks in Season 106: the Path pages in the final week, including the scenario wording, and the playoff view once the real wild card matchups appear.

Then:

- **18. League calendar:** which week the league should be on, and on what dates, through the playoffs. Uses `playoff_odds_snapshots.computed_at` (exclude backfilled rows) plus the finish times from 18a, adjusted for games per week.

Release 3: Games hub.

- Replaces the Elo Matchup and Elo Games tabs. Each game shows its Elo prediction or result and a short team comparison; the week picker includes upcoming weeks. Clicking a game opens a detailed matchup page. Elo keeps Ratings and History.
- Use played games only for the data behind previews; needs the games marked first (item 19).
- **Matchup preview** on the game page, also exported as one image: each offense beside the defense it faces, then the reverse, each cell with value, league rank and heat color. Stats were chosen by what predicted results in this league ([Statistics](statistics.md#what-predicts-results-in-this-league)), adjusted for opponent strength, over the whole season rather than recent weeks:
  - Overall: points per drive, series success %, TANY/A. Passing: ANY/A. Turnovers per drive.
  - Pass disruption: deflections plus interceptions per pass attempt.
  - Rushing: touchdown-and-fumble-adjusted yards per carry and 20+ yard run rate, labeled as weak predictors (no rushing stat predicts much here).
  - Not used: yards per carry, broken tackles, yards after contact, sack rate, drops, penalties.
  - Special teams (net punting, touchbacks, field goals) predicted nothing; show only as a labeled side note, or leave out.
  - Needs completions, passing yards, rushing yards, 20+ yard runs, deflections and defensive interceptions stored per team, then a re-sync of past seasons.
- **Post-game win expectancy on each game page** (built, see Done): the Games hub game page shows the same number and stat comparison as the "Who deserved it" tab.

**19. Played games only.** Calculate the "how good is this team or QB" stats from games users actually played. Not in a release yet; it touches most calculations, so it starts with a planning session.

**Why**

- In Madden, user skill matters more than anything else, and a simulated game does not measure it. Most simulated games are also S2W: one team is set to win in advance, based on who was available. The result says nothing about skill or luck.
- Simulated stats look different too: about 18% more passing yards and half the interceptions (0.6 a team against 1.3).
- We can now tell the two apart ([Statistics](statistics.md)): 120 of 947 games so far were simulated. Most team-seasons have 0 to 2, a few have 8 to 10, and no playoff game was simulated.
- **Keep expectations modest.** With so few simulated games, most teams will barely move. The aim is less noise, not new headlines.

**Simulated games still count.** They are part of the league: they affect records, seeding, awards, XP, progression, regression and injuries. So this is a toggle, never a removal. Official records, seeds, tiebreakers and clinch marks always use every game.

**What to calculate from played games**

- **PyPAT:** points for and against in played games only.
- **Luck:** actual win % over all games, simulated included, minus played-only PyPAT %. It then catches both kinds of luck: winning more than your scoring says you should, and being helped or hurt by sims. Example: a team at 62.5% overall whose played games rate it at 50% is 12.5 points lucky, or two wins over 16 games.
- **Elo:** a rating of teams when a user is in control, across seasons. The expectation to test: it predicts played games better than today's Elo.
- **QB stats:** which users are having the best seasons with their QBs, and whose numbers sims are dragging down or propping up. Showing the change in rank between the two views would answer that directly.
- **Efficiency and team profiles**, for the same reason.
- **Matchup previews in the Games hub (Release 3):** use played games for all the data behind them, so a preview shows how the two users really play.

**The toggle: decide this first**

- The site already has many controls: season, regular season or playoffs, conference, SoS season, tabs. Another one on every page would make it harder to use, so the leading idea is a single site-wide toggle.
- Which setting is the default, and does the choice stick between visits?
- How does a page, a shared link or an export show which setting is on without adding clutter? Exports must match the screen.
- What do pages it cannot affect do?
- Could some stats always use played games, with no toggle at all? Luck and matchup previews are candidates.

**Other questions for planning**

- SoS: rate opponents on played games only? Does a simulated game still count as part of a team's schedule?
- Playoff odds and win predictions use Elo. If played-only Elo predicts better, should they switch to it regardless of the toggle? Future games could still end up simulated, and past odds snapshots should not be rewritten.
- What to show when a team or QB has few played games: minimums, greying out, and whether they count in ranks, percentiles and color scales. QB minimums are based on team games today.
- Season 103 is missing many player lines, so its QB and per-play numbers stay incomplete either way.

**Technical notes**

- **Marking games:** store played, simulated or unknown on the game itself, worked out from `catchesAllowed`, with an admin override. Use new columns: every sync overwrites the current `simmed` column with NeonSportz's flag, which is always false, and games sync before box scores do.
- **Games page SIM label:** fixed on Dec 31, 2026 by working out simulated games from `catchesAllowed` when games are read. Stored marks, with an admin override, are still the plan here, so every calculation reads one source.
- **Backfill:** `catchesAllowed` is already stored for every completed game, so marking old games needs no new download. QB rows have no link to their game and need one (season, week and team identify it).
- **Elo:** ratings carry across seasons, so played-only needs its own full history. Backtest in the existing harness: skip simulated games, count them at reduced weight, or keep as is, and score each on played games only.
- **Caching:** most site caches need the setting in their key (standings, trends, Elo, QB, efficiency). Working out the second version on first request, rather than warming both, keeps deploys and syncs fast.

**Suggested order:** mark the games and fix the Games page; backtest Elo; plan the toggle with those results in hand; then PyPAT, Luck, QB stats and efficiency behind it. Marking the games should come before the Games hub, which needs it.

**Considered and dropped:** rating what an owner adds beyond the roster by comparing played and simulated results (most teams have few simulated games, and S2W decides the winner); judging sims against Elo expectations (same reasons). Replaying simulated games with Elo to redo the standings is possible, but would change little.

## Later

- **15. More predictive Elo.** Needs new inputs, not more tuning. Test after the season; change the site only if it clearly beats log loss 0.5948 in most seasons.
- **16. Compare two teams that are not scheduled to play**, inside the Games hub.
- **17. Standout stats on team pages.**

## Inbox

New ideas land here and are sorted at each release.

- On wide screens QB Room shares a row with the taller Road Ahead, so its table scrolls sideways and the later columns are hidden until scrolled.
- On the dark theme, faded team logos on the schedule and points-per-drive charts are very hard to see, dark ones especially.
- NeonSportz sometimes changes a player's roster ID in old seasons (seen in Season 103). A full QB re-sync would then split one quarterback's all-time record in two. Match returning QBs by name and team, or keep the first ID.
- The Super Bowl is a neutral site, but game predictions would give the listed home team home-field advantage. No effect while the Elo home advantage setting is 0.
- Between the first and third wild card game appearing in a conference, the picture can already show an actual matchup that the clinch marks do not reflect. Check whether NeonSportz ever posts them separately.
- The live Elo margin cap setting is 21, but the docs and changelog say 28. Decide which is right.
- Elimination proof misses cases where two teams ahead still play each other, so one must finish ahead (Season 105 Titans after Week 14, Patriots after Week 16). Marks appear late, never wrongly.
- Home Best Games Ahead: the Outlook column is cut off at desktop width.
- On phones, the Path page's "What each finish gets them" table hides its Playoffs, Division and No. 1 seed columns until scrolled sideways, and Playoffs is the one people want most.

## Done

- 13. Post-game win expectancy and its charts: a "Who deserved it" tab on Games (one bar per game with a single-game comparison) and an "Expected Wins" tab on Standings (actual wins against expected wins for every team); the Games page SIM label and Simmed export now work (Dec 31, 2026). Judgment calls are in [Win expectancy decisions](win-expectancy-decisions.md)
- Path to the playoffs page rebuilt around each team's own situation, reviewed on every team at nine points of Season 105. It keeps "Who to root for" through the final week and lists several helpful games for teams that win out (Dec 31, 2026)
- 9. Combined AFC and NFC export on Picture and Probability, with a Conference column (Dec 30, 2026)
- Final-week scenarios on team path pages are short plain-English lists with the team's own result first (Dec 30, 2026)
- 10. Elimination grid on the Playoffs Seeds tab, showing proven possible, out, and clinched-better marks for seeds 1–7 by division with desktop-layout PNG and per-team data exports (Dec 30, 2026)
- Playoff view across Playoffs, Home, Games and team profiles once the regular season ends (Dec 30, 2026)
- Title chances now update with playoff results (Dec 30, 2026)
- 14. Strength of schedule chart, as its own Standings tab and in each team page's Road Ahead, with the lines at 50% rather than the league average (Dec 30, 2026)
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
