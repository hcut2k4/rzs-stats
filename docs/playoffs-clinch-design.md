# Clinch / Eliminated: design (sound by construction)

A marker must never be wrong; a missing marker is the fallback. One class: `playoffs/ClinchAnalyzer.java` (same package as PlayoffSeeding so it can call the Madden seeder).

## Layer 1: record math (no tiebreakers needed)

Points = 2W + T per team; `min(t)` = current record with every remaining game lost, `max(t)` = every remaining game won. Extremes taken independently per team cover more than the possible outcomes, so every check is sound. Tiebreakers never matter when `min(a) > max(b)` (all rules sort by win % first). Equal win % always counts as a threat.

A(t) = conference teams u != t with max(u) >= min(t). S(t) = conference teams with min(u) > max(t).

| Marker | Condition |
|---|---|
| Clinched division | min(t) > max(u) for every division rival |
| Eliminated from division | some rival has min(u) > max(t) |
| Clinched 1 seed | min(t) > max(u) for every other conference team |
| Eliminated from 1 seed | any conference team u has min(u) > max(t) |
| Clinched playoffs | clinched division, or sum over divisions D of max(0, abs(A∩D) - 1) <= 2 |
| Eliminated from playoffs | eliminated from division and sum over D of max(0, abs(S∩D) - 1) >= 3 |

Implications applied afterwards: clinched 1 seed => clinched division => clinched playoffs; eliminated from playoffs => eliminated from division => eliminated from 1 seed. "Top 7 by win %" alone is NOT sufficient for clinching (a worse-record division winner still takes a seed).

### Conference positions

Keep the union of two inclusive ranges, with positions 8 and worse represented by 8. Let d be the number of divisions in the conference (normally four).

- As a division winner, start at 1. For the best position add the number of other divisions represented in S. Each of those winners must finish ahead. For the worst position add the number represented in A. Every winner that could finish ahead belongs to A.
- As a non-winner, start at d + 1. For the best position add the sum of max(0, count − 1) over divisions using S. At most one rival per division can leave that group as a winner. For the worst position use A instead. If any non-winner finishes ahead, its division winner must also be at least level on record and therefore in A. This includes the team's own division when it loses the title.
- Drop ranges incompatible with the division marker and intersect with the playoff and No. 1 markers. A remaining seed is null. A seed worse than every remaining position is safe. Other excluded seeds are out.

## Layer 2: exhaustive search over W/L/T

- Depth-first over all remaining regular-season games in the whole league (not per conference: SoV/SoS link conferences). Open (team, goal) pairs only.
- Node pruning: treat assigned games as played and run Layer 1; if a pair is proven achieved in every completion set `seenTrue`, proven failing everywhere set `seenFalse`; skip the subtree when every open pair is settled. No symmetry/dominance pruning (Madden's rule is not monotonic: a win can cost a team its spot).
- Leaf: win = 1-0, tie = 0-0; seed with Madden rules; set seenTrue / seenFalse per pair.
- Point-margin rule: if a pair's result depended on a decision made at a margin-dependent step, set both flags (pessimistic for clinching, permissive for elimination).
- After the search: CLINCHED if !seenFalse, ELIMINATED if !seenTrue.
- Search only on complete 17-game schedules under Madden rules, by default with at most 12 remaining games and 20 seconds total. On goal timeout use Layer 1 only.

Goal pruning can skip changes within the field. After goal completion, use the remaining deadline for a separate W/L/T traversal tracking positions still unseen. An ambiguous conference keeps all its bounded positions for every team. Stop when no unseen positions remain. Only a completed traversal can remove unseen positions. A timeout discards all partial seed evidence and preserves the goal markers and their exhaustive flag. Constrained analyses skip seed work. Once the season ends, reconciled actual seeds override both layers for the affected conferences.

## Engine addition

`Result` gains `List<PointTie> pointTies`:
```java
record PointTie(String conference, boolean divisionTitle, Set<String> tied, Step step)
```
Emitted each time a tied set is split by, or left unresolved after, a margin-dependent step (NET_POINTS_*, COMBINED_RANKING_*, NET_TOUCHDOWNS, COIN_TOSS, UNRESOLVED). Ambiguous when: any team in `tied` has a remaining game counted by the step; or the step is combined ranking / net touchdowns / coin toss; or unresolved. A decision that falls through every checklist step to the alphabetical fallback (`Step.ALPHABETICAL` in the Trace) is also ambiguous: the engine's ordering there is arbitrary and different margins could change it (review finding: two division rivals tied on every criterion after identical W/L results but different margins). Any such ambiguity or unresolved conference makes the entire conference ambiguous for that outcome.

## Interface
```java
enum Goal { PLAYOFFS, DIVISION, ONE_SEED }
enum Marker { CLINCHED, ELIMINATED, NONE }
record Matchup(int week, String home, String away) {}
record Season(List<Team> teams, List<Game> completed, List<Matchup> remaining) {}
record Analysis(Map<String, Map<Goal, Marker>> markers, boolean exhaustive, long seeded, Map<String, List<String>> seeds) {}
static Analysis analyze(Season season, Function<List<Game>, Result> seeder, Duration budget)
```
The step turning an outcome into Games is shared with the Phase 2 simulator.

## Test oracle
- Synthetic 16-team leagues (2 conferences x 2 divisions x 4), random schedules with n <= 9 remaining, ties included, records forced level so point steps are reached.
- Reference oracle: enumerate all 3^n outcomes x margins {1, 7, 35} per decided game with real scores; no Layer 1, no pruning, no PointTie.
- The seed oracle checks both layers across scores and margins in two- and four-division conferences. The attained seed stays null and every safe seed is worse than the attained position. Search must exclude additional seeds even with unchanged goal markers.
- Properties: every marker holds in every oracle outcome; any outcome where margins change a status was flagged ambiguous; odds are exactly 1.0 under CLINCHED and 0.0 under ELIMINATED.
- Regressions: 7th-best record missing because of a weaker division winner (no clinch); season-104 Washington (a win costs the spot); a point-differential division title; incomplete schedule (Layer 2 off).
- Differential test against research/seeding/engine.py madden27 on fixtures.

## Risks and cuts
Risks: incomplete PointTie metadata or engine state leaking between groups (oracle guards it); Layer 2 depends on the tiebreak model (99.85% accurate; strict mode = treat every tie at a goal's cutoff as ambiguous); missing games; runtime in weeks 16-17.
Cut order if short on time: parallelism, node pruning (cap n at 10), block-position refinement (conference-wide ambiguity), Layer 2 entirely (Layer 1 alone is sound).

## Implementation deviations (2026-11-22)

- Use the requested defaults of 12 remaining games and a 20-second budget, configurable with `rzs.playoffs.clinch.max-remaining-games` and `rzs.playoffs.clinch.budget`.
- Compute lazily on the first clinch request after eviction, as requested, instead of adding work to sync/cache warming. Cache keys are season parameter plus rules, with shared eviction after sync, matching the existing picture cache.
- Use the documented conservative conference-wide point-margin ambiguity cut instead of refining tied-block cutoff positions. Alphabetical fallback is ambiguous when tied teams have future games; with no future games the actual completed Madden result is final.
- Generalize the table's three wild cards to `7 - division count` for the required synthetic two-division conferences. The oracle caught an incorrect elimination when applying the NFL constant to those leagues. For four divisions the original table is unchanged.
- On incomplete schedules, Layer 1 reserves unlisted games up to 17 per team and compares exact cross-multiplied percentages if scheduled totals differ. Layer 2 is disabled.
- The deterministic 300-league oracle uses 1–4 remaining games (within the requested n <= 8), enumerating all seven outcome/margin choices per game. Separate runtime cases cover 8, 10 and 12 remaining games.
