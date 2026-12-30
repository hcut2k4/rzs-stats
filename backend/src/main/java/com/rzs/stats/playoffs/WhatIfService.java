package com.rzs.stats.playoffs;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import com.rzs.stats.service.EloQueryService;
import com.rzs.stats.service.EloService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

@Service
public class WhatIfService {
    public record Pick(Integer gameId, String result) {}
    @JsonDeserialize(using = WhatIfRequestDeserializer.class)
    public record Request(Integer season, String rules, List<Pick> picks, Integer simulations) {}
    public record RemainingGame(int gameId, int week, EloService.Team home, EloService.Team away, double homeWinProb) {}
    public record Remaining(int season, Integer nextWeek, List<RemainingGame> games) {}
    public record Row(EloService.Team team, String division, OddsService.Odds odds, OddsService.Odds baseline,
                      List<Double> seedOdds, boolean dependsOnScores) {}
    public record Seed(@JsonUnwrapped PlayoffPictureService.Row row, OddsService.Odds odds, boolean dependsOnScores) {}
    public record Conference(String name, List<Row> teams, List<Seed> seeds, List<Seed> scenarioSeeds) {}
    public record Response(int season, String rules, int picked, int remaining, int simulations, boolean exact,
                           List<Conference> conferences) {}

    private final ComputeGate gate;
    @org.springframework.beans.factory.annotation.Value("${playoffs.nfl-comparison:false}")
    private boolean nflComparison;

    private final SeasonStateLoader loader;
    private final EloQueryService elo;
    private final SimulationService simulator;
    private final OddsService baseline;
    private final CacheManager caches;
    private final PlayoffPictureService picture;
    private record Key(int season, String rules, List<Pick> picks, int simulations, long generation) {}

    public WhatIfService(SeasonStateLoader loader, EloQueryService elo, SimulationService simulator, OddsService baseline, CacheManager caches, ComputeGate gate, PlayoffPictureService picture) {
        this.gate = gate;
        this.loader = loader;
        this.elo = elo;
        this.simulator = simulator;
        this.baseline = baseline;
        this.caches = caches;
        this.picture = picture;
    }

    public Remaining remaining(Integer season) {
        var state = loader.load(season);
        var probabilities = state.remainingGames().isEmpty() ? Map.<Integer, Double>of() : elo.homeWinProbabilities(state.season());
        return new Remaining(state.season(), state.nextWeek(), state.remainingGames().stream()
                .map(g -> new RemainingGame(g.gameId(), g.week(), state.identities().get(g.home()),
                        state.identities().get(g.away()), probabilities.get(g.gameId()))).toList());
    }

    @org.springframework.transaction.annotation.Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Response simulate(Request request) {
        if (request == null) throw bad("Request is required");
        String rules = request.rules() == null ? "madden" : request.rules();
        if (!rules.equals("madden") && !rules.equals("nfl")) throw bad("Rules must be madden or nfl");
        int simulations = request.simulations() == null ? baseline.simulationCount() : request.simulations();
        if (simulations < 1 || simulations > 20000) throw bad("Simulations must be between 1 and 20000");
        var picks = request.picks() == null ? List.<Pick>of() : request.picks();
        if (picks.size() > WhatIfRequestDeserializer.MAX_PICKS) throw bad("Too many picks");
        long generation = baseline.generation();
        var state = loader.load(request.season());
        if (picks.size() > state.remainingGames().size()) throw bad("Too many picks for the remaining schedule");
        var ids = new HashSet<Integer>();
        state.remainingGames().forEach(g -> ids.add(g.gameId()));
        var forced = new HashMap<Integer, SimulationService.Outcome>();
        for (var pick : picks) {
            if (pick == null || pick.gameId() == null || !ids.contains(pick.gameId())) throw bad("Pick must name a remaining regular-season game");
            if (pick.result() == null) throw bad("Result must be home, away or tie");
            var outcome = switch (pick.result()) {
                case "home" -> SimulationService.Outcome.HOME;
                case "away" -> SimulationService.Outcome.AWAY;
                case "tie" -> SimulationService.Outcome.TIE;
                default -> throw bad("Result must be home, away or tie");
            };
            if (forced.putIfAbsent(pick.gameId(), outcome) != null) throw bad("Duplicate gameId");
        }
        var key = new Key(state.season(), rules, picks.stream().sorted(Comparator.comparing(Pick::gameId)).toList(), simulations, generation);
        var cache = caches.getCache("playoffWhatIf");
        var cached = cache.get(key, Response.class);
        if (cached != null) return cached;
        try {
            return cache.get(key, () -> compute(state, rules, forced, simulations, generation));
        } catch (Cache.ValueRetrievalException e) {
            if (e.getCause() instanceof RuntimeException cause) throw cause;
            throw e;
        }
    }

    private Response compute(SeasonStateLoader.State state, String rules,
                             Map<Integer, SimulationService.Outcome> forced, int simulations, long generation) {
        var selected = rules.equals("madden") ? SimulationService.Rules.MADDEN : SimulationService.Rules.NFL;
        long seed = SimulationService.mix(((long) state.season() << 32) ^ Objects.hashCode(state.nextWeek()) ^ rules.hashCode());
        var baselineResponse = baseline.available(state.season(), rules);
        var probabilities = state.remainingGames().isEmpty() ? Map.<Integer, Double>of() : elo.homeWinProbabilities(state.season());
        if (baselineResponse == null || !Objects.equals(baselineResponse.throughWeek(), state.throughWeek())
                || !Objects.equals(baselineResponse.nextWeek(), state.nextWeek())) {
            baselineResponse = baseline.compute(state, rules, probabilities, generation);
            baseline.publish(generation, baselineResponse);
        }
        var base = new HashMap<String, OddsService.Row>();
        baselineResponse.conferences().forEach(c -> c.teams().forEach(r -> base.put(r.team().abbrName(), r)));
        var playoffSchedule = state.remainingGames().isEmpty() ? picture.playoffGames(state) : null;
        return gate.execute(() -> {
            boolean exact = forced.size() == state.remainingGames().size();
            var scenarioGames = syntheticGames(state, forced);
            var scenarioResult = SimulationService.seed(state.teams(), scenarioGames, selected);
            var exactResult = exact ? scenarioResult : null;
            var uncertain = new HashSet<>(exact ? dependsOnScores(exactResult) : Set.<String>of());
            var result = !forced.isEmpty() && (!exact || !uncertain.isEmpty())
                    ? simulator.simulate(state, probabilities, forced, simulations, seed, selected, true) : null;
            if (exact && result != null) result.teams().forEach((team, count) -> {
                if (fractional(count.playoffs(), result.simulations()) || fractional(count.division(), result.simulations())
                        || fractional(count.oneSeed(), result.simulations())
                        || count.seedCounts().stream().anyMatch(n -> fractional(n, result.simulations()))) uncertain.add(team);
            });
            var ranks = new HashMap<String, Integer>();
            if (exact) exactResult.conferences().values().forEach(rs -> rs.forEach(r -> r.teams().forEach(t -> ranks.put(t, r.position()))));
            var odds = new HashMap<String, OddsService.Odds>();
            var seedOdds = new HashMap<String, List<Double>>();
            double denominator = result == null ? 1 : Math.max(1, result.simulations());
            for (var team : state.teams()) {
                String abbr = team.abbr();
                var count = result == null ? null : result.teams().get(abbr);
                if (forced.isEmpty()) {
                    odds.put(abbr, base.get(abbr).odds());
                    seedOdds.put(abbr, base.get(abbr).seedOdds());
                } else if (exact && !uncertain.contains(abbr)) {
                    int rank = ranks.get(abbr);
                    odds.put(abbr, new OddsService.Odds(rank <= 7 ? 1 : 0,
                            exactResult.divisionRanks().get(abbr).position() == 1 ? 1 : 0, rank == 1 ? 1 : 0));
                    var fractions = new ArrayList<Double>();
                    for (int i = 1; i <= 7; i++) fractions.add(rank == i ? 1.0 : 0.0);
                    seedOdds.put(abbr, List.copyOf(fractions));
                } else {
                    odds.put(abbr, new OddsService.Odds(count.playoffs() / denominator, count.division() / denominator, count.oneSeed() / denominator));
                    seedOdds.put(abbr, count.seedCounts().stream().map(n -> n / denominator).toList());
                }
            }
            var scenarioRows = new TreeMap<String, List<Seed>>();
            if (state.remainingGames().isEmpty()) {
                picture.picture(state, rules, scenarioResult, playoffSchedule, nflComparison).conferences().forEach(c -> scenarioRows.put(c.name(),
                        c.seeds().stream().map(row -> new Seed(row, odds.get(row.team().abbrName()), false)).toList()));
            } else {
                scenarioRows.putAll(seedRows(state, rules, scenarioGames, scenarioResult,
                        exact ? uncertain : dependsOnScores(scenarioResult), odds));
            }
            var conferences = new TreeMap<String, List<Row>>();
            for (var team : state.teams()) conferences.computeIfAbsent(team.conference(), k -> new ArrayList<>())
                    .add(new Row(state.identities().get(team.abbr()), team.division(), odds.get(team.abbr()), base.get(team.abbr()).odds(), seedOdds.get(team.abbr()), exact && uncertain.contains(team.abbr())));
            return new Response(state.season(), rules, forced.size(), state.remainingGames().size(), state.remainingGames().isEmpty() ? 0 : simulations, exact,
                    conferences.entrySet().stream().map(e -> new Conference(e.getKey(), e.getValue().stream()
                            .sorted(Comparator.comparingDouble((Row r) -> r.odds().playoffs()).reversed().thenComparing(r -> r.team().abbrName()))
                            .toList(), exact ? scenarioRows.get(e.getKey()) : null, scenarioRows.get(e.getKey()))).toList());
        });
    }

    private static boolean fractional(long count, int simulations) { return count != 0 && count != simulations; }

    static List<PlayoffSeeding.Game> syntheticGames(SeasonStateLoader.State state, Map<Integer, SimulationService.Outcome> forced) {
        var games = new ArrayList<>(state.completedGames());
        for (var g : state.remainingGames()) {
            var outcome = forced.get(g.gameId());
            if (outcome == null) continue;
            games.add(new PlayoffSeeding.Game(g.week(), g.home(), g.away(),
                    outcome == SimulationService.Outcome.TIE ? 20 : outcome == SimulationService.Outcome.HOME ? 24 : 17,
                    outcome == SimulationService.Outcome.TIE ? 20 : outcome == SimulationService.Outcome.AWAY ? 24 : 17));
        }
        return games;
    }

    static Set<String> dependsOnScores(PlayoffSeeding.Result result) {
        var relevant = new HashSet<String>();
        result.conferences().values().forEach(rs -> rs.stream().filter(r -> r.position() <= 7).forEach(r -> relevant.addAll(r.teams())));
        result.divisionRanks().forEach((team, rank) -> { if (rank.position() == 1) relevant.add(team); });
        var uncertain = new HashSet<String>();
        for (var trace : result.trace()) {
            if (trace.tied().size() < 2 || Collections.disjoint(relevant, trace.tied())) continue;
            boolean scores = trace.step() != null && switch (trace.step()) {
                case COMBINED_RANKING_CONFERENCE, COMBINED_RANKING_ALL, NET_POINTS_COMMON, NET_POINTS_CONFERENCE,
                        NET_POINTS_ALL, NET_TOUCHDOWNS, COIN_TOSS, ALPHABETICAL -> true;
                default -> false;
            };
            if ((scores && !trace.remaining().equals(trace.tied())) || trace.status() == PlayoffSeeding.Status.UNRESOLVED)
                uncertain.addAll(trace.tied());
        }
        return Set.copyOf(uncertain);
    }

    private Map<String, List<Seed>> seedRows(SeasonStateLoader.State state, String rules,
                                              List<PlayoffSeeding.Game> games, PlayoffSeeding.Result result,
                                              Set<String> uncertain, Map<String, OddsService.Odds> odds) {
        var otherSeeds = new HashMap<String, Integer>();
        if (nflComparison) {
            var other = SimulationService.seed(state.teams(), games,
                    rules.equals("madden") ? SimulationService.Rules.NFL : SimulationService.Rules.MADDEN);
            other.conferences().values().stream().flatMap(Collection::stream)
                    .filter(r -> r.position() <= 7 && r.teams().size() == 1)
                    .forEach(r -> otherSeeds.put(r.teams().iterator().next(), r.position()));
        }
        var reasons = new TiebreakExplainer().explain(result, state.identities());
        var divisions = new HashMap<String, String>();
        state.teams().forEach(t -> divisions.put(t.abbr(), t.division()));
        var conferences = new TreeMap<String, List<Seed>>();
        result.conferences().forEach((name, ranks) -> {
            var rows = new ArrayList<Seed>();
            for (var rank : ranks) {
                if (rank.position() > 7) continue;
                String abbr = rank.teams().iterator().next();
                var record = result.records().get(abbr);
                int divisionRank = result.divisionRanks().get(abbr).position();
                var row = new PlayoffPictureService.Row(rank.position(), null, state.identities().get(abbr), divisions.get(abbr),
                        divisionRank, divisionRank == 1, record.wins(), record.losses(), record.ties(),
                        otherSeeds.get(abbr), reasons.getOrDefault(abbr, List.of()), PlayoffPictureService.Source.ENGINE, null);
                rows.add(new Seed(row, odds.get(abbr), uncertain.contains(abbr)));
            }
            conferences.put(name, List.copyOf(rows));
        });
        return conferences;
    }

    private static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
}
