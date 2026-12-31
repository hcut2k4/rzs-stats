package com.rzs.stats.playoffs;

import com.rzs.stats.service.EloService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
public class ClinchService {
    public record Row(EloService.Team team, String playoffs, String division, String oneSeed, List<String> seeds) {}
    public record Response(int season, String rules, boolean exhaustive, List<Row> teams) {}
    private final SeasonStateLoader loader;
    private final ComputeGate gate;
    private final PlayoffPictureService picture;
    private final int cap;
    private final Duration budget;

    public ClinchService(SeasonStateLoader loader,
                         @Value("${rzs.playoffs.clinch.max-remaining-games:12}") int cap,
                         @Value("${rzs.playoffs.clinch.budget:20s}") Duration budget, ComputeGate gate, PlayoffPictureService picture) {
        this.gate = gate;
        this.picture = picture;
        this.loader = loader; this.cap = cap; this.budget = budget;
    }

    public int canonicalSeason(Integer season, String rules) {
        if (!"madden".equals(rules) && !"nfl".equals(rules))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Rules must be madden or nfl");
        return season == null ? loader.load(null).season() : season;
    }

    public Object cacheKey(Integer season, String rules) {
        return new org.springframework.cache.interceptor.SimpleKey(canonicalSeason(season, rules), rules);
    }


    @Cacheable(value = "playoffClinch", key = "#root.target.cacheKey(#season, #rules)", sync = true)
    public Response clinch(Integer season, String rules) {
        if (!"madden".equals(rules) && !"nfl".equals(rules))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Rules must be madden or nfl");
        var state = loader.load(season);
        var schedule = new ClinchAnalyzer.Season(state.teams(), state.completedGames(), state.remainingGames().stream()
                .map(g -> new ClinchAnalyzer.Matchup(g.week(), g.home(), g.away())).toList());
        var analysis = gate.execute(() -> ClinchAnalyzer.analyze(schedule, games -> SimulationService.seed(state.teams(), games, SimulationService.Rules.MADDEN),
                rules.equals("nfl") ? Duration.ZERO : budget, cap));
        Map<String, Map<String, Integer>> actual = state.remainingGames().isEmpty() ? picture.actualSeeds(state, rules) : Map.of();
        return new Response(state.season(), rules, analysis.exhaustive(), state.teams().stream().map(t -> {
            var seeds = actual.get(t.conference());
            if (seeds != null) {
                int seed = seeds.getOrDefault(t.abbr(), 8);
                return new Row(state.identities().get(t.abbr()), marker(seed <= 7), marker(seed <= 4), marker(seed == 1),
                        ClinchAnalyzer.seedMarks(java.util.Set.of(seed)));
            }
            var markers = analysis.markers().get(t.abbr());
            return new Row(state.identities().get(t.abbr()), value(markers.get(ClinchAnalyzer.Goal.PLAYOFFS)),
                    value(markers.get(ClinchAnalyzer.Goal.DIVISION)), value(markers.get(ClinchAnalyzer.Goal.ONE_SEED)),
                    analysis.seeds().get(t.abbr()));
        }).toList());
    }

    public ClinchAnalyzer.Analysis constrained(SeasonStateLoader.State state, String rules,
                                               java.util.Map<ClinchAnalyzer.Matchup, SimulationService.Outcome> forced) {
        var schedule = new ClinchAnalyzer.Season(state.teams(), state.completedGames(), state.remainingGames().stream()
                .map(g -> new ClinchAnalyzer.Matchup(g.week(), g.home(), g.away())).toList());
        return gate.execute(() -> ClinchAnalyzer.analyze(schedule, games -> SimulationService.seed(state.teams(), games, SimulationService.Rules.MADDEN),
                rules.equals("nfl") ? Duration.ZERO : budget, cap, forced));
    }

    private static String marker(boolean achieved) {
        return achieved ? "clinched" : "eliminated";
    }

    private static String value(ClinchAnalyzer.Marker marker) {
        return marker == ClinchAnalyzer.Marker.NONE ? null : marker.name().toLowerCase(Locale.ROOT);
    }
}
