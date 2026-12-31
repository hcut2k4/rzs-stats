package com.rzs.stats.playoffs;

import java.time.Duration;
import java.util.*;
import java.util.function.Function;

import static com.rzs.stats.playoffs.PlayoffSeeding.*;

public final class ClinchAnalyzer {
    public enum Goal { PLAYOFFS, DIVISION, ONE_SEED }
    public enum Marker { CLINCHED, ELIMINATED, NONE }
    public record Matchup(int week, String home, String away) {}
    public record Season(List<Team> teams, List<Game> completed, List<Matchup> remaining) {
        public Season {
            teams = List.copyOf(teams); completed = List.copyOf(completed); remaining = List.copyOf(remaining);
            var names = new HashSet<String>();
            for (var team : teams) if (!names.add(team.abbr())) throw new IllegalArgumentException("Duplicate team");
            for (var game : completed) {
                validate(names, game.week(), game.home(), game.away());
                if (game.homeScore() < 0 || game.awayScore() < 0) throw new IllegalArgumentException("Negative score");
            }
            for (var game : remaining) validate(names, game.week(), game.home(), game.away());
        }
    }
    public record Analysis(Map<String, Map<Goal, Marker>> markers, boolean exhaustive, long seeded,
                           Map<String, List<String>> seeds) {}
    private record Pair(String team, Goal goal) {}

    private ClinchAnalyzer() {}

    private static void validate(Set<String> names, int week, String home, String away) {
        if (week < 0 || week > 17 || home.equals(away) || !names.contains(home) || !names.contains(away))
            throw new IllegalArgumentException("Invalid regular-season matchup");
    }

    public static Analysis analyze(Season season, Function<List<Game>, Result> seeder, Duration budget) {
        return analyze(season, seeder, budget, 12);
    }

    public static Analysis analyze(Season season, Function<List<Game>, Result> seeder, Duration budget, int cap) {
        return analyze(season, seeder, budget, cap, Map.of(), new HashMap<>());
    }

    public static Analysis analyze(Season season, Function<List<Game>, Result> seeder, Duration budget, int cap,
                                   Map<Matchup, SimulationService.Outcome> forced) {
        return analyze(season, seeder, budget, cap, forced, null);
    }

    private static Analysis analyze(Season season, Function<List<Game>, Result> seeder, Duration budget, int cap,
                                    Map<Matchup, SimulationService.Outcome> forced, Map<String, Bounds> bounds) {
        if (!season.remaining().containsAll(forced.keySet()) || forced.values().stream().anyMatch(Objects::isNull))
            throw new IllegalArgumentException("Invalid forced matchup");
        var base = records(season, forced, bounds);
        if (season.remaining().size() > cap || budget.isZero() || budget.isNegative()
                || !completeSchedule(season)) return finish(base, bounds, null);
        var open = new ArrayList<Pair>();
        base.forEach((team, goals) -> goals.forEach((goal, marker) -> {
            if (marker == Marker.NONE) open.add(new Pair(team, goal));
        }));
        long deadline = System.nanoTime() + budget.toNanos();
        var search = new Search(season, seeder, open, deadline, forced);
        search.visit(new ArrayList<>(season.completed()), 0);
        ComputeGate.checkpoint();
        if (search.expired) return finish(base, bounds, null);
        for (int i = 0; i < open.size(); i++) {
            var pair = open.get(i);
            base.get(pair.team()).put(pair.goal(), !search.no[i] ? Marker.CLINCHED : !search.yes[i] ? Marker.ELIMINATED : Marker.NONE);
        }
        return finish(base, bounds, search);
    }

    public static Game outcome(Matchup game, int outcome) {
        return new Game(game.week(), game.home(), game.away(), outcome == 0 ? 1 : 0, outcome == 1 ? 1 : 0);
    }

    private static final class Search {
        final Season season;
        final Function<List<Game>, Result> seeder;
        final List<Pair> pairs;
        final long deadline;
        final Map<Matchup, SimulationService.Outcome> forced;
        final boolean[] yes, no;
        final Set<String> futureTeams = new HashSet<>();
        boolean expired;
        long seeded;

        Search(Season season, Function<List<Game>, Result> seeder, List<Pair> pairs, long deadline, Map<Matchup, SimulationService.Outcome> forced) {
            this.forced = forced;
            season.remaining().forEach(g -> { futureTeams.add(g.home()); futureTeams.add(g.away()); });
            this.season = season; this.seeder = seeder; this.pairs = pairs; this.deadline = deadline;
            yes = new boolean[pairs.size()]; no = new boolean[pairs.size()];
        }

        // Goal pruning skips outcomes that can change seeds. Spend only the remaining budget on them.
        void refine(Map<String, Set<Integer>> positions) {
            var unseen = new HashMap<String, Set<Integer>>();
            positions.forEach((team, possible) -> {
                if (possible.size() > 1) unseen.put(team, new HashSet<>(possible));
            });
            collect(new ArrayList<>(season.completed()), 0, unseen);
            if (!expired && System.nanoTime() < deadline) unseen.forEach((team, missing) -> positions.get(team).removeAll(missing));
        }

        void collect(ArrayList<Game> games, int depth, Map<String, Set<Integer>> unseen) {
            if (unseen.isEmpty()) return;
            ComputeGate.checkpoint();
            if (System.nanoTime() >= deadline) { expired = true; return; }
            if (depth < season.remaining().size()) {
                if (season.remaining().size() - depth > 1 && nothingNew(games, depth, unseen)) return;
                for (int i = 0; i < 3 && !expired; i++) {
                    games.add(outcome(season.remaining().get(depth), i));
                    collect(games, depth + 1, unseen);
                    games.removeLast();
                }
                return;
            }
            var result = seeder.apply(games);
            var ambiguous = ambiguousConferences(result, futureTeams);
            for (var team : season.teams())
                if (ambiguous.contains(team.conference())) unseen.remove(team.abbr());
            for (var ranks : result.conferences().values()) for (var rank : ranks) for (var team : rank.teams()) {
                var missing = unseen.get(team);
                if (missing == null) continue;
                missing.remove(Math.min(8, rank.position()));
                if (missing.isEmpty()) unseen.remove(team);
            }
        }

        // Record bounds hold for every margin and tiebreak below this node, so disjoint positions cannot appear there.
        boolean nothingNew(List<Game> games, int depth, Map<String, Set<Integer>> unseen) {
            var bounds = new HashMap<String, Bounds>();
            var goals = records(new Season(season.teams(), games, season.remaining().subList(depth, season.remaining().size())), forced, bounds);
            return unseen.entrySet().stream().allMatch(e ->
                    Collections.disjoint(bounds.get(e.getKey()).possible(goals.get(e.getKey())), e.getValue()));
        }

        void visit(ArrayList<Game> games, int depth) {
            if (System.nanoTime() >= deadline || Thread.currentThread().isInterrupted()) { expired = true; return; }
            boolean settled = true;
            for (int i = 0; i < pairs.size(); i++) settled &= yes[i] && no[i];
            if (settled) return;
            if (depth < season.remaining().size()) {
                var bounds = records(new Season(season.teams(), games, season.remaining().subList(depth, season.remaining().size())), forced, null);
                boolean proven = true;
                for (int i = 0; i < pairs.size(); i++) {
                    if (yes[i] && no[i]) continue;
                    var p = pairs.get(i);
                    var marker = bounds.get(p.team()).get(p.goal());
                    if (marker == Marker.CLINCHED) yes[i] = true;
                    else if (marker == Marker.ELIMINATED) no[i] = true;
                    else proven = false;
                }
                if (proven) return;
                for (int outcome = 0; outcome < 3 && !expired; outcome++) {
                    var fixed = forced.get(season.remaining().get(depth));
                    if (fixed != null && fixed.ordinal() != outcome) continue;
                    games.add(outcome(season.remaining().get(depth), outcome));
                    visit(games, depth + 1);
                    games.removeLast();
                }
                return;
            }
            var result = seeder.apply(games); seeded++;
            var ambiguous = ambiguousConferences(result, futureTeams);
            for (int i = 0; i < pairs.size(); i++) {
                var p = pairs.get(i);
                var conference = season.teams().stream().filter(t -> t.abbr().equals(p.team())).findFirst().orElseThrow().conference();
                if (ambiguous.contains(conference)) { yes[i] = true; no[i] = true; continue; }
                boolean achieved = achieved(result, p.team(), p.goal());
                yes[i] |= achieved; no[i] |= !achieved;
            }
        }
    }

    static boolean completeSchedule(Season season) {
        return counts(season).values().stream().allMatch(n -> n == 17);
    }

    static Set<String> ambiguousConferences(Result result, Set<String> futureTeams) {
        var ambiguous = new HashSet<>(result.unresolvedConferences().keySet());
        for (var tie : result.pointTies()) {
            var step = tie.step();
            boolean unknown = step == null || step == TiebreakerRules.Step.NET_TOUCHDOWNS
                    || step == TiebreakerRules.Step.COIN_TOSS
                    || step == TiebreakerRules.Step.COMBINED_RANKING_ALL
                    || step == TiebreakerRules.Step.COMBINED_RANKING_CONFERENCE
                    || tie.tied().stream().anyMatch(futureTeams::contains);
            if (unknown) ambiguous.add(tie.conference());
        }
        return ambiguous;
    }

    static boolean achieved(Result result, String team, Goal goal) {
        if (goal == Goal.DIVISION) return result.divisionRanks().get(team).position() == 1;
        return result.conferences().values().stream().flatMap(Collection::stream)
                .anyMatch(r -> r.teams().contains(team) && r.position() <= (goal == Goal.ONE_SEED ? 1 : 7));
    }

    private static Map<String, Integer> counts(Season season) {
        var totals = new HashMap<String, Integer>();
        season.teams().forEach(t -> totals.put(t.abbr(), 0));
        season.completed().forEach(g -> { totals.merge(g.home(), 1, Integer::sum); totals.merge(g.away(), 1, Integer::sum); });
        season.remaining().forEach(g -> { totals.merge(g.home(), 1, Integer::sum); totals.merge(g.away(), 1, Integer::sum); });
        return totals;
    }

    private static Map<String, Map<Goal, Marker>> records(Season season, Map<Matchup, SimulationService.Outcome> forced,
                                                            Map<String, Bounds> bounds) {
        var totals = counts(season);
        var points = new HashMap<String, Integer>();
        var played = new HashMap<String, Integer>();
        season.teams().forEach(t -> { points.put(t.abbr(), 0); played.put(t.abbr(), 0); });
        season.completed().forEach(g -> {
            points.merge(g.home(), g.homeScore() > g.awayScore() ? 2 : g.homeScore() == g.awayScore() ? 1 : 0, Integer::sum);
            points.merge(g.away(), g.awayScore() > g.homeScore() ? 2 : g.homeScore() == g.awayScore() ? 1 : 0, Integer::sum);
            played.merge(g.home(), 1, Integer::sum); played.merge(g.away(), 1, Integer::sum);
        });
        for (var g : season.remaining()) {
            var fixed = forced.get(g);
            if (fixed == null) continue;
            points.merge(g.home(), fixed == SimulationService.Outcome.HOME ? 2 : fixed == SimulationService.Outcome.TIE ? 1 : 0, Integer::sum);
            points.merge(g.away(), fixed == SimulationService.Outcome.AWAY ? 2 : fixed == SimulationService.Outcome.TIE ? 1 : 0, Integer::sum);
            played.merge(g.home(), 1, Integer::sum); played.merge(g.away(), 1, Integer::sum);
        }
        var min = new HashMap<String, Integer>();
        var max = new HashMap<String, Integer>();
        totals.replaceAll((t, n) -> Math.max(17, n));
        season.teams().forEach(t -> {
            min.put(t.abbr(), points.get(t.abbr()));
            max.put(t.abbr(), points.get(t.abbr()) + 2 * (totals.get(t.abbr()) - played.get(t.abbr())));
        });
        var markers = new TreeMap<String, Map<Goal, Marker>>();
        for (var team : season.teams()) {
            String t = team.abbr();
            boolean division = true, one = true, outDivision = false, outOne = false;
            var threats = new HashMap<String, Integer>();
            var ahead = new HashMap<String, Integer>();
            for (var rival : season.teams()) {
                String u = rival.abbr();
                if (t.equals(u) || !team.conference().equals(rival.conference())) continue;
                boolean above = (long) min.get(t) * totals.get(u) > (long) max.get(u) * totals.get(t);
                boolean below = (long) min.get(u) * totals.get(t) > (long) max.get(t) * totals.get(u);
                one &= above; outOne |= below;
                if (team.division().equals(rival.division())) { division &= above; outDivision |= below; }
                if (!above) threats.merge(rival.division(), 1, Integer::sum);
                if (below) ahead.merge(rival.division(), 1, Integer::sum);
            }
            int divisions = (int) season.teams().stream().filter(u -> u.conference().equals(team.conference()))
                    .map(Team::division).distinct().count();
            int worstWild = divisions + 1 + threats.values().stream().mapToInt(n -> n - 1).sum();
            int bestWild = divisions + 1 + ahead.values().stream().mapToInt(n -> n - 1).sum();
            boolean playoffs = division || worstWild <= 7;
            boolean outPlayoffs = outDivision && bestWild > 7;
            if (bounds != null) {
                int worstWinner = 1 + threats.size() - (threats.containsKey(team.division()) ? 1 : 0);
                bounds.put(t, new Bounds(1 + ahead.size(), worstWinner, bestWild, worstWild));
            }
            var goals = new EnumMap<Goal, Marker>(Goal.class);
            goals.put(Goal.PLAYOFFS, marker(playoffs, outPlayoffs));
            goals.put(Goal.DIVISION, marker(division, outDivision));
            goals.put(Goal.ONE_SEED, marker(one, outOne));
            markers.put(t, goals);
        }
        return markers;
    }

    private static Marker marker(boolean clinched, boolean eliminated) {
        return clinched ? Marker.CLINCHED : eliminated ? Marker.ELIMINATED : Marker.NONE;
    }

    private static Analysis finish(Map<String, Map<Goal, Marker>> markers, Map<String, Bounds> bounds, Search search) {
        var frozen = new TreeMap<String, Map<Goal, Marker>>();
        markers.forEach((team, goals) -> {
            if (goals.get(Goal.ONE_SEED) == Marker.CLINCHED) goals.put(Goal.DIVISION, Marker.CLINCHED);
            if (goals.get(Goal.DIVISION) == Marker.CLINCHED) goals.put(Goal.PLAYOFFS, Marker.CLINCHED);
            if (goals.get(Goal.PLAYOFFS) == Marker.ELIMINATED) goals.put(Goal.DIVISION, Marker.ELIMINATED);
            if (goals.get(Goal.DIVISION) == Marker.ELIMINATED) goals.put(Goal.ONE_SEED, Marker.ELIMINATED);
            frozen.put(team, Map.copyOf(goals));
        });
        var seeds = new HashMap<String, List<String>>();
        if (bounds != null) {
            var positions = new HashMap<String, Set<Integer>>();
            bounds.forEach((team, range) -> positions.put(team, range.possible(frozen.get(team))));
            if (search != null) search.refine(positions);
            positions.forEach((team, possible) -> seeds.put(team, seedMarks(possible)));
        }
        return new Analysis(Collections.unmodifiableMap(frozen), search != null, search == null ? 0 : search.seeded, Map.copyOf(seeds));
    }

    private record Bounds(int bestWinner, int worstWinner, int bestWild, int worstWild) {
        Set<Integer> possible(Map<Goal, Marker> goals) {
            var positions = new HashSet<Integer>();
            if (goals.get(Goal.DIVISION) != Marker.ELIMINATED)
                for (int i = bestWinner; i <= worstWinner; i++) positions.add(Math.min(i, 8));
            if (goals.get(Goal.DIVISION) != Marker.CLINCHED)
                for (int i = bestWild; i <= worstWild; i++) positions.add(Math.min(i, 8));
            if (goals.get(Goal.ONE_SEED) == Marker.CLINCHED) positions.retainAll(Set.of(1));
            if (goals.get(Goal.ONE_SEED) == Marker.ELIMINATED) positions.remove(1);
            if (goals.get(Goal.PLAYOFFS) == Marker.CLINCHED) positions.remove(8);
            if (goals.get(Goal.PLAYOFFS) == Marker.ELIMINATED) positions.retainAll(Set.of(8));
            return positions;
        }
    }

    static List<String> seedMarks(Set<Integer> possible) {
        int worst = Collections.max(possible);
        return java.util.stream.IntStream.rangeClosed(1, 7)
                .mapToObj(i -> possible.contains(i) ? null : i > worst ? "safe" : "out").toList();
    }
}
