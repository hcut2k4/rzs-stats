package com.rzs.stats.playoffs;

import java.util.*;
import java.util.concurrent.*;
import static com.rzs.stats.playoffs.ClinchAnalyzer.*;
import static com.rzs.stats.playoffs.ScenarioService.Classification;

class LegacyScenarioService {
    ScenarioService.Scenarios scenarios(SeasonStateLoader.State state, String abbr, String rules) {
        var season = new Season(state.teams(), state.completedGames(), state.remainingGames().stream()
                .map(g -> new Matchup(g.week(), g.home(), g.away())).toList());
        int n = season.remaining().size();
        if (n == 0 || n > 16 || !completeSchedule(season)) return null;
        var values = classify(season, abbr, rules);
        return new ScenarioService.Scenarios(n, "Assumes no game ends in a tie. Results that would come down to point differential or a coin toss are not listed.",
                new ScenarioService.Goals(ScenarioService.describe(state, abbr, values[0]),
                        ScenarioService.describe(state, abbr, values[1]), ScenarioService.describe(state, abbr, values[2])));
    }

    static Classification[][] classify(Season season, String abbr, String rules) {
        int count = 1 << season.remaining().size();
        var values = new Classification[Goal.values().length][count];
        String conference = season.teams().stream().filter(t -> t.abbr().equals(abbr)).findFirst().orElseThrow().conference();
        var futureTeams = new HashSet<String>();
        season.remaining().forEach(g -> { futureTeams.add(g.home()); futureTeams.add(g.away()); });
        int workers = Math.min(8, Runtime.getRuntime().availableProcessors());
        try (var executor = Executors.newFixedThreadPool(workers)) {
            var tasks = new ArrayList<Callable<Void>>();
            for (int worker = 0; worker < workers; worker++) {
                int start = worker * count / workers, end = (worker + 1) * count / workers;
                tasks.add(() -> {
                    var games = new ArrayList<>(season.completed());
                    season.remaining().forEach(g -> games.add(outcome(g, 0)));
                    for (int assignment = start; assignment < end; assignment++) {
                        for (int i = 0; i < season.remaining().size(); i++)
                            games.set(season.completed().size() + i, outcome(season.remaining().get(i),
                                    (assignment & (1 << i)) != 0 ? 0 : 1));
                        var result = rules.equals("madden") ? MaddenSeeding.madden27().seed(season.teams(), games)
                                : PlayoffSeeding.seedForPicture(season.teams(), games);
                        boolean unknown = ambiguousConferences(result, futureTeams).contains(conference);
                        for (var goal : Goal.values()) values[goal.ordinal()][assignment] = unknown ? Classification.UNKNOWN
                                : achieved(result, abbr, goal) ? Classification.IN : Classification.OUT;
                    }
                    return null;
                });
            }
            for (var future : executor.invokeAll(tasks)) future.get();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Scenario search interrupted", e);
        } catch (ExecutionException e) {
            throw new IllegalStateException("Scenario search failed", e.getCause());
        }
        return values;
    }
}
