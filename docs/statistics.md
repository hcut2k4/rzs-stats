# Statistics

**The ethos**: surface the truth behind the scoreboard. W-L records are noisy — one-score games are largely random. PyPAT and SoS cut through that noise to show who is actually playing well and who has been lucky. Every design decision (H2H exclusion in SoS, game-weighted SoS Total, week-based opponent quality for active seasons) exists to minimize bias and maximize signal.

## Key Concepts

### PyPAT (Pythagorean PAT Win Expectancy)
Win expectancy derived from scoring differential, not W-L record. Uses Chase Stuart's dynamic exponent.

```
base     = (pf + pa) / games
exponent = base ^ 0.251
pyPAT    = pf^exponent / (pf^exponent + pa^exponent)
```

Scale: 0–1. 0.5 = break-even. A team with 0.70 PyPAT would be expected to win 70% of games given their scoring margin.

### Luck
`winDiff = actual wins − (pyPAT × games)`

Positive = won more games than scoring margin predicted (lucky). Negative = deserved more wins. Normalizes over time — a strong predictor of regression or rebound.

### Post-game win expectancy (PGWE) and Expected Wins
The chance each team would win a finished game if it were replayed with the same key stats, from the two teams' box score totals instead of the score. Luck asks whether your points matched your record; this asks whether your play did.

```
series      = firstDowns + (thirdAtt − thirdConv) + intsLost + fumLost
yds/series  = totalYds / series        fd rate = firstDowns / series        TO = intsLost + fumLost
x           = 0.27·Δ(yds/series) + 12.25·Δ(fd rate) − 0.745·Δ(TO)          Δ = home − away
P(home win) = 1 / (1 + e^−x)           P(away win) = 1 − P(home win)
```

A series is each time a team started a fresh set of downs, counted by how it ended: a first down earned, a failed third down, or a turnover. Failed fourth downs are not in the count. Teams that earned a first down on a higher share of their series, moved the ball farther each time and gave it away less had the better game. Null, never 0.5, when either team's row is missing or has no series.

**Season Expected Wins** = the sum of a team's PGWE across its regular-season games; the chart plots actual wins (tie = 0.5) minus that sum, over exactly the games that have usable stats. Differences across the league add to zero.

**How the formula was chosen** (`research/win-expectancy/`, run `python3 -P fit.py` after `fetch.py`): about 30 candidates were fit as logistic regressions on 793 played regular-season games (seasons 103-106 through Week 7, simulated games and ties excluded), each scored on a season it was not fitted on.

- Held-out, the favored team won 85.4% (log loss 0.301). Calibration is good from 60% up (said 75-85%, won 77-85%; said 90-97%, won 95%) and weak only for near coin flips (said 55%, won 44% of 73 games).
- On games it was not fitted on: 121 simulated games 87.6%, 39 playoff games 84.6%.
- Weights hold up when any one season is left out: yards per series 0.24-0.28, first-down rate 11.4-13.5, turnovers -0.64 to -0.81. Bootstrap 95% ranges: 0.20-0.35, 10.0-14.5 and -0.90 to -0.62.
- It needs only team totals, so it covers all completed games including Season 103; a version built on player stats left out 167 games and did no better.
- Left out on purpose: touchdowns, field goals and red zone scoring (they are the score, so the chart would repeat the result); failed fourth downs and rushing attempts (they track results mostly because losing teams go for it and winners run out the clock); Elo and home field (this judges the game played, not who should have won).
- Limits: no play-by-play, so it cannot see when things happened, garbage time or return touchdowns. Simulated games count, so win totals match the standings.
- Refit after each season; change the constants in `WinExpectancyCalculator` only if the held-out accuracy or calibration clearly improves.

### Strength of Schedule (SoS)
Average PyPAT of opponents, with these refinements:

1. **Game-weighted, not opponent-weighted**: The average runs over one entry *per game on the schedule*, so a division rival played twice contributes twice. Averaging distinct opponents instead under-weights division rivals (14 unique opponents across a 17-game schedule) and was worth up to 5 points of SoS and 12 places of ranking.

2. **H2H exclusion**: Each opponent's PyPAT is recalculated *removing games vs. the subject team*. Prevents circular bias — without this, strong teams would artificially lower their own SoS.

3. **Three columns**:
   - **SoS Played**: Opponents faced so far
   - **SoS Left**: Remaining opponents (from unplayed games)
   - **SoS Total**: Game-count-weighted average: `(SoS_Played × gamesPlayed + SoS_Left × gamesLeft) / totalGames`
     - Because both sides average one value per game, this is exactly the mean over the full schedule
     - **NOT a union average** — that approach lets weak played-only opponents drag Total below both Played and Left

4. **Toggle (once any team has played 3 games)**: Played, Left and Total all use the same opponent-quality source, including on team profiles. Previous-season opponent quality through Week 9; current-season quality from Week 10 through the playoffs. Finished seasons use their own season. The toggle overrides the default. Season index 0 uses current-season quality. The latest completed regular-season week determines the default (Week 10 is index 9); loading or empty weeks use previous-season quality. The toggle is hidden until some team has played 3 games, because before that an opponent's only games are the ones against you and nothing survives the H2H exclusion.

5. **Unratable opponents are null, never 0.0**: If an opponent has no games left after H2H exclusion, they contribute nothing. If *no* opponent on a column could be rated, the column is `null` — "no data", which is not the same as a 0.0 rating. Each column is weighted by the games it actually rated, so Total stays the mean over every rated game.

---

### Elo
Rolling team strength that carries across seasons. Config is persisted and tunable at `PUT /api/admin/elo/config` (`EloConfig` record, validated on write):

| Knob | Default meaning |
|------|-----------------|
| `initialRating` | Every team's starting rating (1500) |
| `k` | Step size per game; validated to 1–100 (25) |
| `divisor` | Logistic scale for win probability (400) |
| `movEnabled` / `marginCap` | Margin-of-victory multiplier, capped at `marginCap` points (28) |
| `homeFieldAdvantage` | Rating points added to the home side for the prediction (0) |
| `offseasonRetention` | Fraction of distance from `initialRating` kept between seasons and at mid-season owner changes (0.78) |

`EloHistoryService` **replays every game in order** to build history — ratings are derived, never stored per game. Playoffs count. Changing config changes all history, so the `eloHistory` cache is evicted with the rest.

**How the defaults were chosen.** Retention 0.78 and cap 28 come from a backtest that grades every completed game, 2,572 across two independent Madden cycles (Madden 26, seasons 96–102, and Madden 27, 103 onward). Each cycle is replayed from 1500; a new cycle never inherits ratings. Every prediction uses only earlier games, so no split is needed. About 9,000 settings were tried, including an early-season K boost:

- **Retention** is nearly flat from 0.67 to 0.80 (within 0.0005 log loss) and worse toward 1.0; 0.90 costs 0.0024. League strength is stickier than the NFL's one-third regression, so the floor was set at 0.75, which costs 0.0003.
- **Home field is 0.** Pooled across both cycles the estimate is -8 Elo (95% CI -21.5 to +5.3), and home teams won 48.6% and 49.1% of games.
- **K 25 / divisor 400 stay.** Only K/divisor affects predictions; the divisor otherwise just rescales the displayed ratings.
- **The early-season K boost was dropped:** the best version gained 0.0006 log loss and beat the no-boost setting by a meaningful margin in only 2 of 10 seasons.
- The cap barely matters; margin of victory itself does (turning it off costs about 0.019).

The chosen setting beats the old defaults (retention 0.90, cap 21) by 0.0028 log loss over all games (0.5977 to 0.5948; 95% interval -0.0047 to -0.0009) and in 9 of 10 seasons. The gain is small, and 445 of the settings tried land within 0.002 of the best, so the choice among them rests on simplicity. Rerun the backtest harness (`EloBacktestReport`, gated by `-DeloBacktest=true`) after each season; retention rests on 8 season boundaries.

Original Elo spec: [Elo ratings implementation](elo-ratings-implementation.md) — its worked examples use the original K 25, cap 21, retention 0.90.

#### Owner changes

Mid-season owner changes regress only the affected team toward 1500, using the same `offseasonRetention` setting and regression as a new season. Regression applies before games in the exact season/week block, including a bye. A change at a season's first observed block gets no extra regression. `OwnerChangeService` supplies the four hardcoded Madden 27 rows, keyed by teamId; other cycles have different IDs. History `change` remains game-only, while the ratings table's weekly change includes regression.

The backtest's all-games log loss at retention 0.78 was 0.594682 with mid-season regression versus 0.594828 without it. This is a small gain inside the noise band, adopted because it matches how the league works. There is no separate owner retention setting.

### Outlook tiers

**Outlook tiers** rate how competitive an unplayed game should be, off the favorite's win chance: Toss-up <55%, Tilt <60%, Lean <70%, Likely <85%, Solid above. Each tier has its own color, deep at the competitive end of its band and fading to nearly white at the far end. `upsetInfo` reuses the same bands to size upsets on completed games, and deliberately returns nothing for a Toss-up — neither side was favored enough for the result to surprise.

### TANY/A and RUSH+ (QB stats)
Total Adjusted Net Yards per Attempt — one number for passing *and* rushing:

```
TANY/A = (passYds − sackYds + rushYds + 20×(passTD + rushTD) − 45×(INT + fumblesLost))
         ÷ (passAtt + sacks + rushAtt)
```

Rushing counts in both numerator and denominator, so volume alone can't inflate it. RUSH+ isolates the rushing contribution: yards above 4 per carry, +20 per rush TD, −45 per estimated lost fumble. **Every estimated fumble is charged to RUSH+**, so it is read alongside TANY/A, not added to it.

Sack yardage and lost fumbles are not in the per-player feed — they're estimated from team game stats (`teamSacks`, `teamFumblesLost` on `QbGameStatEntity`).

**Qualification** gates the leaderboard. Default minimum attempts by scope: WEEK → 10, SEASON → `10 × team games played`, ALLTIME → 250 (`ALLTIME_MIN_ATT`), or 50 for playoffs (`ALLTIME_PLAYOFF_MIN_ATT`). Unqualified QBs are filtered out unless `includeUnqualified=true`, get no `rank`, and are excluded from heat-map ranges. `minAtt` overrides the default.

### Team efficiency (Pts/Drive, Pts/Play, Series %)
Play-by-play does not exist in the feed, so these are rebuilt from per-game box-score totals. Season figures sum the components across games first and divide once, so they are never averages of per-game rates. Any rate with a zero denominator is `null`, not 0.

```
plays   = passAtt (every passer) + rushAtt (every rusher) + sacks taken
offTD   = passTD + rushTD
drives  = offTD + FGA + punts + INT + fumbles lost + (4th-down att - conv)
offPts  = 6*offTD + 3*FGM + (XPM + 2*2PtConv) * min(1, offTD / (XPA + 2PtAtt))

Pts/Drive = offPts / drives          Pts/Play = offPts / plays
Series %  = (1D + offTD) / (1D + drives)
Net Pts/Drive = offense Pts/Drive - defense Pts/Drive
```

- **Offensive points only.** Each touchdown earns one PAT try, so tries beyond our own touchdowns followed defensive or return scores. The PAT points are scaled down to the share that followed offensive touchdowns. Rebuilding the whole scoreboard from the feeds (offensive and defensive touchdowns, field goals, PATs, safeties) matched 109 of 116 sampled team-games exactly; the misses fit kick and punt return touchdowns, which no feed reports, so those points are never charged to either side.
- **Red zone trips are corrected in played games only.** In games users play, Madden counts a touchdown scored from outside the 20 as a trip, and NeonSportz passes that through: `trips = max(RZ TDs, reported trips - (offTD - RZ TDs))` per team-game. In simulated games Madden often leaves those touchdowns out, so the reported trips are used unchanged. Field goals count once in both.
- **Spotting simulated games.** NeonSportz's own `simmed` flag is always false and there is no time of possession. Madden only records catches allowed by defenders when it simulates, so a game counts as simulated when both teams' `catchesAllowed` add up to 15 or more. Checked on all 947 completed games through Season 106 Week 6: 827 played games had 0 to 10 (the few above 0 are traded players' lines on the wrong team in Season 103), 120 simulated games had 22 or more. A game not yet backfilled counts as played.
- **How the red zone rule was checked.** A player's longest run or catch, and players who scored on every touch, prove where some touchdowns started (1,638 regular-season team-games where player and team touchdowns agree). Subtracting long touchdowns removed a provably real trip in 3 of 1,435 played team-games and 45 of 203 simulated ones. Known leftovers: a touchdown from exactly the 20 usually is not a red zone touchdown to Madden, and in simulated games Madden misses about 12% of provable red zone touchdowns (35 of 285), cause unknown. Neither is corrected, so simulated games read slightly low.
- **Drives are estimated** from how each one ended. End-of-half kneel-downs and clock-outs are not visible in the box score and are not counted.
- **Season 103 (index 0) has no drive numbers.** NeonSportz has lost player lines for much of it, and a missing punting line leaves no trace in the team totals, so `drives`, Pts/Drive, net, Series % and TO/Drive are `null`. 3rd % and RZ TD % come from the team feed and are unaffected.
- **Per-play numbers skip games with missing lines.** A team-game is skipped for plays, Pts/Play, Yds/Play and Sack % when pass or rush attempts are zero, player pass or rush yards cover under 75% of the team total, or it scored a touchdown with no kicking line and no 2-point try. Season 103 also skips team-games whose completeness flag is still null. In later seasons, an unset flag is treated as complete when both attempt counts are positive. A side needs at least half its games to show them; `playGames` says how many it used.
- **Defense** is the same formulas applied to the opponent's row in the same game. A game counts only when both teams have a row, which skips forfeits and concessions.
- `3rd %`, `RZ TD %`, `TO/Drive` and `Sack %` (sacks / (pass attempts + sacks)) complete the table. On defense, turnovers and sacks become takeaways and sacks made.
- Raw only: no opponent adjustment yet.

---

## What predicts results in this league

Tested 2026-12-29 on NeonSportz weekly box scores, regular season, seasons 103-106 (through Week 6). Each game was predicted from both teams' season-to-date numbers (offense minus defense allowed), needing 4 prior games each: 520 games. Score is the correlation with the final margin (0 = no use, 1 = perfect). Gaps under about 0.05 are not meaningful. 120 games were dropped because player and team passing totals disagree (107 of them in season 103).

| Stat | Score | Adjusted for opponents |
|---|---|---|
| Point differential (baseline) | 0.45 | |
| Points per drive | 0.45 | 0.46 |
| Passer rating | 0.43 | 0.45 |
| Series success % | 0.42 | 0.44 |
| TANY/A, team (pass + rush) | 0.42 | 0.44 |
| ANY/A | 0.40 | 0.43 |
| Yards per attempt | 0.36 | |
| Completion % | 0.35 | |
| Interception rate (lower is better) | 0.33 | |
| Yards per play | 0.32 | |
| Turnovers per drive (lower is better) | 0.29 | |
| Deflections + interceptions per attempt (defense) | 0.25 | |
| 20+ yard run rate | 0.16 | 0.16 |
| Rush yards per carry with TD +20, fumble -45 | 0.12 | 0.14 |
| Yards per carry | 0.07 | |
| Broken tackles, yards after contact, sack rate, drops, penalty yards, FG %, net punting | about 0 | |

- Whole-season numbers beat last-4-games numbers for points per drive, series success, TANY/A and ANY/A.
- Passer rating did about as well as ANY/A here; ANY/A is preferred because it counts sacks.

