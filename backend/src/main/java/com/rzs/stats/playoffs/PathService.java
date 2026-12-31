package com.rzs.stats.playoffs;

import com.rzs.stats.service.EloQueryService;
import com.rzs.stats.service.EloService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

@Service
public class PathService {
    public record Markers(String playoffs, String division, String oneSeed) {}
    public record WinOut(double playoffs, double division, double oneSeed, boolean controlsDestiny) {}
    public record Ceiling(Integer bestSeed, List<Double> seedOdds) {}
    public record WinsNeeded(int finalWins, String record, double chance, double playoffs, double division, double oneSeed) {}
    public record RootGame(int gameId, Integer week, EloService.Team home, EloService.Team away, String rootFor, double swing) {}
    public record NextGame(int gameId, int week, EloService.Team home, EloService.Team away, double winProb, OddsService.Odds ifWin, OddsService.Odds ifLoss) {}
    public record Response(int season, String rules, EloService.Team team, int wins, int losses, int ties,
                           int remainingGames, int simulations, OddsService.Odds current, Markers markers,
                           WinOut winOut, Ceiling ceiling, List<WinsNeeded> winsNeeded,
                           List<RootGame> winOutRisks, String rootGoal, List<RootGame> rootThisWeek, ScenarioService.Scenarios scenarios,
                           Integer nextWeek, NextGame nextGame, List<String> seeds) {}

    private final ComputeGate gate;
    private final SeasonStateLoader loader;
    private final OddsService odds;
    private final ClinchService clinch;
    private final LeverageService leverage;
    private final SimulationService simulator;
    private final EloQueryService elo;
    private final int simulations;
    private final ScenarioService scenarios;

    public PathService(SeasonStateLoader loader, OddsService odds, ClinchService clinch, LeverageService leverage,
                       SimulationService simulator, EloQueryService elo,
                       @Value("${playoffs.path-simulations:10000}") int simulations, ComputeGate gate, ScenarioService scenarios) {
        if (simulations <= 0) throw new IllegalArgumentException("Path simulations must be positive");
        this.gate = gate;
        this.loader = loader; this.odds = odds; this.clinch = clinch; this.leverage = leverage;
        this.simulator = simulator; this.elo = elo; this.simulations = simulations; this.scenarios = scenarios;
    }

    public int canonicalSeason(Integer season, String rules) { return odds.canonicalSeason(season, rules); }

    public Object cacheKey(Integer season, String abbr, String rules) {
        return new org.springframework.cache.interceptor.SimpleKey(canonicalSeason(season, rules), abbr, rules);
    }


    @Cacheable(value = "playoffPath", key = "#root.target.cacheKey(#season, #abbr, #rules)", sync = true)
    public Response path(Integer season, String abbr, String rules) {
        if (!"madden".equals(rules) && !"nfl".equals(rules))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Rules must be madden or nfl");
        var state = loader.load(season);
        var team = state.teams().stream().filter(t -> t.abbr().equals(abbr)).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown team"));
        var baseline = odds.odds(state.season(), rules);
        var matrix = leverage.matrix(state.season(), state.nextWeek(), rules);
        var markerResponse = clinch.clinch(state.season(), rules);
        var probs = state.remainingGames().isEmpty() ? Map.<Integer, Double>of() : elo.homeWinProbabilities(state.season());
        var tracked = odds.baseline(state.season(), rules).baseline();
        return gate.execute(() -> {
            var row = baseline.conferences().stream().flatMap(c -> c.teams().stream())
                    .filter(r -> r.team().abbrName().equals(abbr)).findFirst().orElseThrow();
            var marker = markerResponse.teams().stream()
                    .filter(r -> r.team().abbrName().equals(abbr)).findFirst().orElseThrow();
            var markers = new Markers(marker.playoffs(), marker.division(), marker.oneSeed());
            long seed = SimulationService.mix(((long) state.season() << 32) ^ Objects.hashCode(state.nextWeek()) ^ rules.hashCode());
            var selected = rules.equals("madden") ? SimulationService.Rules.MADDEN : SimulationService.Rules.NFL;
            var forced = new HashMap<Integer, SimulationService.Outcome>();
            var constraints = new HashMap<ClinchAnalyzer.Matchup, SimulationService.Outcome>();
            for (var g : state.remainingGames()) if (involves(g, abbr)) {
                var outcome = g.home().equals(abbr) ? SimulationService.Outcome.HOME : SimulationService.Outcome.AWAY;
                forced.put(g.gameId(), outcome);
                constraints.put(new ClinchAnalyzer.Matchup(g.week(), g.home(), g.away()), outcome);
            }
            var conditioned = simulator.conditioned(state, probs, forced, simulations, seed, selected, abbr);
            var winning = conditioned.simulation();
            boolean finished = state.remainingGames().isEmpty();
            var winOdds = finished ? row.odds() : fractions(winning, abbr);
            boolean destiny = finished ? row.odds().playoffs() == 1 : clinch.constrained(state, rules, constraints).markers().get(abbr)
                    .get(ClinchAnalyzer.Goal.PLAYOFFS) == ClinchAnalyzer.Marker.CLINCHED;
            int finalGames = row.wins() + row.losses() + row.ties() + forced.size();
            int maxWins = row.wins() + forced.size();
            var buckets = new TreeMap<>(tracked.allWins().get(abbr));
            buckets.putIfAbsent(maxWins, new SimulationService.WinBucket(0, 0, 0, 0));
            var needed = buckets.entrySet().stream()
                    .map(e -> {
                        var b = e.getValue(); double n = b.simulations(); int w = e.getKey();
                        String record = w + "-" + (finalGames - w - row.ties()) + (row.ties() == 0 ? "" : "-" + row.ties());
                        double chance = n / Math.max(1, tracked.simulations());
                        // The win-out run samples this record far more often than the baseline does.
                        return w == maxWins ? new WinsNeeded(w, record, chance, winOdds.playoffs(), winOdds.division(), winOdds.oneSeed())
                                : new WinsNeeded(w, record, chance, b.playoffs() / n, b.division() / n, b.oneSeed() / n);
                    }).toList();
            int divisionCount = (int) state.teams().stream().filter(t -> t.conference().equals(team.conference()))
                    .map(PlayoffSeeding.Team::division).distinct().count();
            Integer best = null;
            if (!"eliminated".equals(markers.playoffs())) for (int i = 0; i < 7; i++) {
                int position = i + 1;
                if ("eliminated".equals(markers.oneSeed()) && position == 1
                        || "eliminated".equals(markers.division()) && position <= divisionCount
                        || "clinched".equals(markers.division()) && position > divisionCount
                        || "clinched".equals(markers.oneSeed()) && position != 1) continue;
                if (row.seedOdds().get(i) > 0 || !finished && winning.teams().get(abbr).seedCounts().get(i) > 0) { best = position; break; }
            }
            var goal = rootGoal(row.odds(), markers);
            NextGame nextGame = null;
            var roots = new ArrayList<RootGame>();
            for (var g : matrix.games()) {
                var pair = g.teams().get(abbr);
                boolean atHome = g.home().abbrName().equals(abbr);
                if (atHome || g.away().abbrName().equals(abbr)) {
                    nextGame = new NextGame(g.gameId(), state.nextWeek(), g.home(), g.away(), atHome ? g.homeWinProb() : 1 - g.homeWinProb(),
                            atHome ? pair.homeWin() : pair.awayWin(), atHome ? pair.awayWin() : pair.homeWin());
                    continue;
                }
                roots.add(root(g.gameId(), state.nextWeek(), g.home(), g.away(), value(pair.homeWin(), goal) - value(pair.awayWin(), goal)));
            }
            var conference = new HashSet<String>();
            state.teams().stream().filter(t -> t.conference().equals(team.conference())).forEach(t -> conference.add(t.abbr()));
            var risks = new ArrayList<RootGame>();
            var candidates = state.remainingGames().stream().filter(g -> !involves(g, abbr)
                            && (conference.contains(g.home()) || conference.contains(g.away())))
                    .sorted(Comparator.comparingInt(SeasonStateLoader.RemainingGame::week).thenComparingInt(SeasonStateLoader.RemainingGame::gameId))
                    .limit(40).toList();
            var fallback = candidates.stream().filter(g -> !conditioned.swings().containsKey(g.gameId()))
                    .sorted(Comparator.comparingDouble((SeasonStateLoader.RemainingGame g) ->
                            conditioned.estimates().containsKey(g.gameId()) ? Math.abs(conditioned.estimates().get(g.gameId()))
                                    : Math.min(probs.get(g.gameId()), 1 - probs.get(g.gameId())))
                            .reversed().thenComparingInt(SeasonStateLoader.RemainingGame::gameId))
                    .limit(10).map(SeasonStateLoader.RemainingGame::gameId).collect(java.util.stream.Collectors.toSet());
            for (var g : candidates) {
                var swing = conditioned.swings().get(g.gameId());
                if (swing == null && fallback.contains(g.gameId())) {
                    var overrides = new HashMap<>(forced);
                    overrides.put(g.gameId(), SimulationService.Outcome.HOME);
                    var home = simulator.simulate(state, probs, overrides, 1500, seed, selected, true);
                    overrides.put(g.gameId(), SimulationService.Outcome.AWAY);
                    var away = simulator.simulate(state, probs, overrides, 1500, seed, selected, true);
                    swing = fractions(home, abbr).playoffs() - fractions(away, abbr).playoffs();
                }
                if (swing != null) risks.add(root(g.gameId(), g.week(), state.identities().get(g.home()), state.identities().get(g.away()), swing));
            }

            return new Response(state.season(), rules, row.team(), row.wins(), row.losses(), row.ties(), forced.size(),
                    baseline.simulations(), row.odds(), markers, new WinOut(winOdds.playoffs(), winOdds.division(), winOdds.oneSeed(), destiny),
                    new Ceiling(best, row.seedOdds()), needed, top(risks), goal, top(roots), scenarios.scenarios(state, abbr, rules),
                    state.nextWeek(), nextGame, marker.seeds());
        });
    }

    private static boolean involves(SeasonStateLoader.RemainingGame g, String abbr) { return g.home().equals(abbr) || g.away().equals(abbr); }
    private static OddsService.Odds fractions(SimulationService.Simulation result, String abbr) {
        var c = result.teams().get(abbr); double n = Math.max(1, result.simulations());
        return new OddsService.Odds(c.playoffs() / n, c.division() / n, c.oneSeed() / n);
    }
    private static String rootGoal(OddsService.Odds now, Markers markers) {
        if (!"clinched".equals(markers.playoffs()) && now.playoffs() < .95) return "playoffs";
        if (markers.division() == null && inPlay(now.division())) return "division";
        if (markers.oneSeed() == null && inPlay(now.oneSeed())) return "oneSeed";
        return "playoffs";
    }
    private static boolean inPlay(double chance) { return chance >= .02 && chance <= .98; }
    private static double value(OddsService.Odds odds, String goal) {
        return switch (goal) { case "division" -> odds.division(); case "oneSeed" -> odds.oneSeed(); default -> odds.playoffs(); };
    }
    private static RootGame root(int id, Integer week, EloService.Team home, EloService.Team away, double swing) {
        return new RootGame(id, week, home, away, swing >= 0 ? "home" : "away", swing);
    }
    private static List<RootGame> top(List<RootGame> games) {
        return games.stream().filter(g -> Math.abs(g.swing()) >= .03)
                .sorted(Comparator.comparingDouble((RootGame g) -> Math.abs(g.swing())).reversed().thenComparingInt(RootGame::gameId))
                .limit(5).toList();
    }
}
