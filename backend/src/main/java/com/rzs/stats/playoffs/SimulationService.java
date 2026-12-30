package com.rzs.stats.playoffs;

import org.springframework.stereotype.Service;

import com.rzs.stats.playoffs.PlayoffPictureService.Matchup;
import com.rzs.stats.playoffs.PlayoffPictureService.Round;

import java.util.*;
import java.util.concurrent.atomic.LongAdder;
import java.util.function.BiConsumer;

@Service
public class SimulationService {
    private ComputeGate gate;
    public SimulationService() {}
    @org.springframework.beans.factory.annotation.Autowired
    public SimulationService(ComputeGate gate) { this.gate = gate; }

    private static final LongAdder SEEDINGS = new LongAdder();
    public static long seedings() { return SEEDINGS.sum(); }
    public static void resetSeedings() { SEEDINGS.reset(); }
    public enum Outcome { HOME, AWAY, TIE }
    public enum Rules { MADDEN, NFL }
    public record Counts(long playoffs, long division, long oneSeed, List<Long> seedCounts) {}
    public record WinBucket(long simulations, long playoffs, long division, long oneSeed) {}
    public record Simulation(int simulations, Map<String, Counts> teams, Map<Integer, WinBucket> wins, Map<String, Map<Integer, WinBucket>> allWins) {}
    public record ChampionshipCounts(long round2, long conferenceFinal, long finalCount, long champion) {}
    public record Championship(Simulation baseline, Map<String, ChampionshipCounts> teams,
                               Map<String, List<String>> proven) {}
    private static final List<String> STAGES = List.of("playoffs", "round2", "conferenceFinal", "final", "champion");
    private static final int ALL_STAGES = (1 << STAGES.size()) - 1;
    @FunctionalInterface
    public interface PlayoffProbability {
        double probability(String home, String away, boolean neutral);
    }

    public Championship championship(SeasonStateLoader.State state, Map<Integer, Double> probs,
                                     int sims, long seed, Rules rules, PlayoffProbability playoffProbability) {
        return championship(state, probs, sims, seed, rules, playoffProbability, null, List.of());
    }

    public Championship championship(SeasonStateLoader.State state, Map<Integer, Double> probs,
                                     int sims, long seed, Rules rules, PlayoffProbability playoffProbability,
                                     PlayoffSeeding.Result settled, List<Matchup> matchups) {
        return run(state, probs, Map.of(), sims, seed, rules, false, null, Objects.requireNonNull(playoffProbability), null, true, settled, matchups);
    }

    public Simulation simulate(SeasonStateLoader.State state, Map<Integer, Double> probs,
                               Map<Integer, Outcome> forced, int sims, long seed, Rules rules) {
        return simulate(state, probs, forced, sims, seed, rules, false);
    }

    public Simulation simulate(SeasonStateLoader.State state, Map<Integer, Double> probs,
                               Map<Integer, Outcome> forced, int sims, long seed, Rules rules,
                               boolean varyForcedMargins) {
        return simulate(state, probs, forced, sims, seed, rules, varyForcedMargins, null);
    }

    public Simulation simulate(SeasonStateLoader.State state, Map<Integer, Double> probs,
                               Map<Integer, Outcome> forced, int sims, long seed, Rules rules,
                               boolean varyForcedMargins, String trackTeam) {
        return run(state, probs, forced, sims, seed, rules, varyForcedMargins, trackTeam, null, null, trackTeam != null, null, List.of()).baseline();
    }

    public Simulation baseline(SeasonStateLoader.State state, Map<Integer, Double> probs,
                               int sims, long seed, Rules rules) {
        return run(state, probs, Map.of(), sims, seed, rules, false, null, null, null, true, null, List.of()).baseline();
    }

    private Championship run(SeasonStateLoader.State state, Map<Integer, Double> probs,
                             Map<Integer, Outcome> forced, int sims, long seed, Rules rules,
                             boolean varyForcedMargins, String trackTeam, PlayoffProbability playoffProbability,
                             BiConsumer<PlayoffSeeding.Result, List<PlayoffSeeding.Game>> observer, boolean collectWins, PlayoffSeeding.Result settled, List<Matchup> matchups) {
        if (gate != null) return gate.execute(() -> runDirect(state, probs, forced, sims, seed, rules,
                varyForcedMargins, trackTeam, playoffProbability, observer, collectWins, settled, matchups));
        return runDirect(state, probs, forced, sims, seed, rules, varyForcedMargins, trackTeam, playoffProbability, observer, collectWins, settled, matchups);
    }

    private Championship runDirect(SeasonStateLoader.State state, Map<Integer, Double> probs,
                             Map<Integer, Outcome> forced, int sims, long seed, Rules rules,
                             boolean varyForcedMargins, String trackTeam, PlayoffProbability playoffProbability,
                             BiConsumer<PlayoffSeeding.Result, List<PlayoffSeeding.Game>> observer, boolean collectWins, PlayoffSeeding.Result settled, List<Matchup> matchups) {
        if (sims <= 0) throw new IllegalArgumentException("Simulations must be positive");
        var ids = new HashSet<Integer>();
        for (var game : state.remainingGames()) {
            if (!ids.add(game.gameId())) throw new IllegalArgumentException("Duplicate game id");
            if (!forced.containsKey(game.gameId())) {
                Double p = probs.get(game.gameId());
                if (p == null || !Double.isFinite(p) || p < 0 || p > 1) throw new IllegalArgumentException("Invalid probability for " + game.gameId());
            }
        }
        if (!ids.containsAll(forced.keySet()) || forced.values().stream().anyMatch(Objects::isNull)) throw new IllegalArgumentException("Invalid forced game");
        var index = new HashMap<String, Integer>();
        for (int i = 0; i < state.teams().size(); i++) index.put(state.teams().get(i).abbr(), i);
        if (trackTeam != null && !index.containsKey(trackTeam)) throw new IllegalArgumentException("Unknown tracked team");
        int buckets = !collectWins ? 0 : 1 + state.teams().stream().mapToInt(t -> (int) (state.completedGames().stream()
                .filter(g -> g.home().equals(t.abbr()) || g.away().equals(t.abbr())).count()
                + state.remainingGames().stream().filter(g -> g.home().equals(t.abbr()) || g.away().equals(t.abbr())).count())).max().orElse(0);
        var winTotals = new long[state.teams().size()][buckets][4];
        boolean bracket = playoffProbability != null;
        int runs = state.remainingGames().isEmpty() && !bracket ? 1 : sims;
        var exact = settled != null ? settled : state.remainingGames().isEmpty() ? seed(state.teams(), state.completedGames(), rules) : null;
        var totals = new long[state.teams().size()][bracket ? 14 : 10];
        boolean settledField = bracket && state.remainingGames().isEmpty();
        var proven = new int[index.size()];
        var facts = new int[index.size()];
        Arrays.fill(proven, ALL_STAGES);
        for (int simulation = 0; simulation < runs; simulation++) {
            ComputeGate.checkpoint();
            var simulated = exact == null ? games(state, probs, forced, simulation, seed, varyForcedMargins) : state.completedGames();
            var result = exact != null ? exact : seed(state.teams(), simulated, rules);
            if (observer != null) observer.accept(result, simulated);
            if (collectWins) for (var team : state.teams())
                winTotals[index.get(team.abbr())][result.records().get(team.abbr()).wins()][0]++;
            result.divisionRanks().forEach((team, rank) -> {
                if (rank.position() == 1) {
                    totals[index.get(team)][1]++;
                    if (collectWins) winTotals[index.get(team)][result.records().get(team).wins()][2]++;
                }
            });
            result.conferences().values().forEach(ranks -> ranks.forEach(rank -> {
                if (rank.position() <= 7) {
                    var row = totals[index.get(rank.teams().iterator().next())];
                    row[0]++;
                    if (rank.position() == 1) row[2]++;
                    row[rank.position() + 2]++;
                    if (collectWins) for (String team : rank.teams()) {
                        var bucket = winTotals[index.get(team)][result.records().get(team).wins()];
                        bucket[1]++;
                        if (rank.position() == 1) bucket[3]++;
                    }
                }
            }));
            if (settledField) Arrays.fill(facts, ALL_STAGES);
            if (bracket) bracket(result, index, totals, simulation, seed, playoffProbability, matchups, settledField ? facts : null);
            // A matchup reached only via a simulated result cannot settle a stage.
            if (settledField) for (int i = 0; i < proven.length; i++) proven[i] &= facts[i];
        }
        var counts = new TreeMap<String, Counts>();
        index.forEach((team, i) -> {
            var row = totals[i];
            counts.put(team, new Counts(row[0], row[1], row[2], Arrays.stream(row, 3, 10).boxed().toList()));
        });
        var allWins = new TreeMap<String, Map<Integer, WinBucket>>();
        if (collectWins) index.forEach((team, i) -> {
            var wins = new TreeMap<Integer, WinBucket>();
            for (int w = 0; w < buckets; w++) {
                var row = winTotals[i][w];
                if (row[0] > 0) wins.put(w, new WinBucket(row[0], row[1], row[2], row[3]));
            }
            allWins.put(team, Collections.unmodifiableMap(wins));
        });
        var stages = new TreeMap<String, ChampionshipCounts>();
        if (bracket) index.forEach((team, i) -> stages.put(team,
                new ChampionshipCounts(totals[i][10], totals[i][11], totals[i][12], totals[i][13])));
        var provenStages = new TreeMap<String, List<String>>();
        if (settledField) index.forEach((team, i) -> provenStages.put(team,
                java.util.stream.IntStream.range(0, STAGES.size()).filter(stage -> (proven[i] & (1 << stage)) != 0)
                        .mapToObj(STAGES::get).toList()));
        return new Championship(new Simulation(!bracket && state.remainingGames().isEmpty() ? 0 : sims,
                Collections.unmodifiableMap(counts), trackTeam == null ? Map.of() : allWins.get(trackTeam), Collections.unmodifiableMap(allWins)), Collections.unmodifiableMap(stages), Collections.unmodifiableMap(provenStages));
    }

    public record Conditional(Simulation simulation, Map<Integer, Double> swings, Map<Integer, Double> estimates) {}

    public Conditional conditioned(SeasonStateLoader.State state, Map<Integer, Double> probs,
                                   Map<Integer, Outcome> forced, int sims, long seed, Rules rules, String team) {
        var counts = new HashMap<Integer, long[]>();
        for (var g : state.remainingGames()) if (!forced.containsKey(g.gameId())) counts.put(g.gameId(), new long[4]);
        var result = run(state, probs, forced, sims, seed, rules, true, team, null, (seeded, games) -> {
            boolean in = ClinchAnalyzer.achieved(seeded, team, ClinchAnalyzer.Goal.PLAYOFFS);
            for (int i = 0; i < state.remainingGames().size(); i++) {
                var count = counts.get(state.remainingGames().get(i).gameId());
                if (count == null) continue;
                var g = games.get(state.completedGames().size() + i);
                int side = g.homeScore() > g.awayScore() ? 0 : 2;
                count[side]++;
                if (in) count[side + 1]++;
            }
        }, true, null, List.of());
        var swings = new HashMap<Integer, Double>();
        counts.forEach((id, c) -> {
            if (Math.min(c[0], c[2]) >= 50) swings.put(id, c[1] / (double) c[0] - c[3] / (double) c[2]);
        });
        var estimates = new HashMap<Integer, Double>();
        counts.forEach((id, c) -> {
            if (c[0] > 0 && c[2] > 0) estimates.put(id, c[1] / (double) c[0] - c[3] / (double) c[2]);
        });
        return new Conditional(result.baseline(), Map.copyOf(swings), Map.copyOf(estimates));
    }

    private void bracket(PlayoffSeeding.Result result, Map<String, Integer> index, long[][] counts,
                         int simulation, long seed, PlayoffProbability probability, List<Matchup> matchups, int[] facts) {
        var finalists = new ArrayList<String>();
        int conference = 0;
        for (var entry : new TreeMap<>(result.conferences()).entrySet()) {
            var seeds = entry.getValue().stream().filter(r -> r.position() <= 7)
                    .sorted(Comparator.comparingInt(PlayoffSeeding.Rank::position))
                    .map(r -> r.teams().iterator().next()).toList();
            if (seeds.size() != 7) throw new IllegalStateException("Championship requires seven seeds per conference");
            if (facts != null) {
                seeds.forEach(team -> facts[index.get(team)] = 1);
                facts[index.get(seeds.getFirst())] = 3;
            }
            int slot = conference++ * 8;
            var alive = round(seeds.subList(1, 7), Round.WILD_CARD, matchups, index, facts, simulation, seed, slot, probability);
            alive.add(seeds.getFirst());
            alive.sort(Comparator.comparingInt(seeds::indexOf));
            alive.forEach(team -> counts[index.get(team)][10]++);
            var conferenceFinal = round(alive, Round.DIVISIONAL, matchups, index, facts, simulation, seed, slot + 3, probability);
            conferenceFinal.sort(Comparator.comparingInt(seeds::indexOf));
            conferenceFinal.forEach(team -> counts[index.get(team)][11]++);
            String finalist = round(conferenceFinal, Round.CONFERENCE, matchups, index, facts, simulation, seed, slot + 5, probability).getFirst();
            counts[index.get(finalist)][12]++;
            finalists.add(finalist);
        }
        if (finalists.size() != 2) throw new IllegalStateException("Championship requires two conferences");
        String champion = round(finalists, Round.SUPER_BOWL, matchups, index, facts, simulation, seed, 16, probability).getFirst();
        counts[index.get(champion)][13]++;
    }

    private ArrayList<String> round(List<String> teams, Round round, List<Matchup> matchups, Map<String, Integer> index,
                                    int[] facts, int simulation, long seed, int slot, PlayoffProbability probability) {
        var unpaired = new ArrayList<>(teams);
        var winners = new ArrayList<String>();
        boolean neutral = round == Round.SUPER_BOWL;
        for (var game : matchups) {
            if (game.round() != round || game.home().equals(game.away())
                    || !unpaired.contains(game.home()) || !unpaired.contains(game.away())) continue;
            unpaired.remove(game.home());
            unpaired.remove(game.away());
            boolean played = game.finished() && game.homeScore() != game.awayScore();
            winners.add(played ? game.winner() : winner(game.home(), game.away(), neutral, simulation, seed, slot, probability));
            slot++;
            if (facts != null) {
                int reached = (1 << (round.ordinal() + 1)) - 1;
                facts[index.get(game.home())] |= reached;
                facts[index.get(game.away())] |= reached;
                if (played) {
                    facts[index.get(game.winner())] |= 1 << (round.ordinal() + 1);
                    facts[index.get(game.loser())] = ALL_STAGES;
                }
            }
        }
        for (int i = 0; i < unpaired.size() / 2; i++) {
            winners.add(winner(unpaired.get(i), unpaired.get(unpaired.size() - 1 - i), neutral, simulation, seed, slot++, probability));
        }
        return winners;
    }

    private String winner(String home, String away, boolean neutral, int simulation, long seed, int slot,
                          PlayoffProbability probability) {
        return draw(simulation, seed, slot) < probability.probability(home, away, neutral) ? home : away;
    }

    private double draw(int simulation, long seed, int slot) {
        // A separate counter domain keeps playoff draws independent of regular-season game IDs.
        return (mix(seed ^ mix(simulation) ^ mix(slot + 0x9e3779b97f4a7c15L)) >>> 11) * 0x1.0p-53;
    }

    public List<PlayoffSeeding.Game> games(SeasonStateLoader.State state, Map<Integer, Double> probs,
                                          Map<Integer, Outcome> forced, int simulation, long seed) {
        return games(state, probs, forced, simulation, seed, false);
    }

    public List<PlayoffSeeding.Game> games(SeasonStateLoader.State state, Map<Integer, Double> probs,
                                          Map<Integer, Outcome> forced, int simulation, long seed,
                                          boolean varyForcedMargins) {
        var games = new ArrayList<>(state.completedGames());
        for (var game : state.remainingGames()) {
            long counter = mix(seed ^ mix(simulation) ^ mix(Integer.toUnsignedLong(game.gameId()) + 0x632be59bd9b4e019L));
            var outcome = forced.get(game.gameId());
            if (outcome == null) outcome = (counter >>> 11) * 0x1.0p-53 < probs.get(game.gameId()) ? Outcome.HOME : Outcome.AWAY;
            long marginCounter = forced.containsKey(game.gameId()) && !varyForcedMargins ? mix(seed ^ game.gameId()) : mix(counter);
            int margin = MARGINS[(int) Long.remainderUnsigned(marginCounter, MARGINS.length)];
            games.add(outcomeGame(game.week(), game.home(), game.away(), outcome, margin));
        }
        return games;
    }

    // Loser scores 20; margins 1, 3, 7, 10, 14, 21 are equally likely; forced ties score 20-20.
    private static final int[] MARGINS = {1, 3, 7, 10, 14, 21};

    public static PlayoffSeeding.Game outcomeGame(int week, String home, String away, Outcome outcome, int margin) {
        if (margin <= 0) throw new IllegalArgumentException("Margin must be positive");
        return new PlayoffSeeding.Game(week, home, away, 20 + (outcome == Outcome.HOME ? margin : 0),
                20 + (outcome == Outcome.AWAY ? margin : 0));
    }

    static PlayoffSeeding.Result seed(List<PlayoffSeeding.Team> teams, List<PlayoffSeeding.Game> games, Rules rules) {
        SEEDINGS.increment();
        return rules == Rules.MADDEN ? MaddenSeeding.madden27().seed(teams, games) : PlayoffSeeding.seedForPicture(teams, games);
    }

    static long mix(long z) {
        z = (z ^ (z >>> 30)) * 0xbf58476d1ce4e5b9L;
        z = (z ^ (z >>> 27)) * 0x94d049bb133111ebL;
        return z ^ (z >>> 31);
    }
}
