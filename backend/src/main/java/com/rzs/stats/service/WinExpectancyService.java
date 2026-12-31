package com.rzs.stats.service;

import com.rzs.stats.model.dto.TeamDto;
import com.rzs.stats.model.dto.WinExpectancyDto;
import com.rzs.stats.model.entity.GameEntity;
import com.rzs.stats.model.entity.TeamGameStatEntity;
import com.rzs.stats.repository.GameRepository;
import com.rzs.stats.repository.TeamGameStatRepository;
import com.rzs.stats.service.QbStatsService.Stage;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;

@Service
public class WinExpectancyService {
    private final TeamGameStatRepository stats;
    private final GameRepository games;
    private final WinExpectancyCalculator calculator;
    private final TeamEfficiencyCalculator efficiency;

    public WinExpectancyService(TeamGameStatRepository stats, GameRepository games,
                                WinExpectancyCalculator calculator, TeamEfficiencyCalculator efficiency) {
        this.stats = stats;
        this.games = games;
        this.calculator = calculator;
        this.efficiency = efficiency;
    }

    private record Key(int week, Long teamPk) {}

    @Cacheable("winExpectancy")
    public WinExpectancyDto winExpectancy(int season, Stage stage) {
        Map<Key, TeamGameStatEntity> rows = new HashMap<>();
        for (var row : stats.findInScope(season, stage.minWeek(), stage.maxWeek())) {
            rows.put(new Key(row.getWeekIndex(), row.getTeam().getId()), row);
        }
        return new WinExpectancyDto(games.findCompletedInScope(season, stage.minWeek(), stage.maxWeek()).stream()
                .filter(game -> game.getHomeTeam() != null && game.getAwayTeam() != null)
                .sorted(Comparator.comparing(GameEntity::getWeekIndex).thenComparing(GameEntity::getGameId))
                .map(game -> toDto(game, rows))
                .toList());
    }

    private WinExpectancyDto.Game toDto(GameEntity game, Map<Key, TeamGameStatEntity> rows) {
        var home = rows.get(new Key(game.getWeekIndex(), game.getHomeTeam().getId()));
        var away = rows.get(new Key(game.getWeekIndex(), game.getAwayTeam().getId()));
        var result = calculator.calculate(home, away);
        return new WinExpectancyDto.Game(game.getGameId(), game.getNsPk(), game.getWeekIndex(), game.getStageIndex(),
                TeamDto.fromEntity(game.getHomeTeam()), TeamDto.fromEntity(game.getAwayTeam()),
                game.getHomeScore(), game.getAwayScore(), efficiency.simmed(home, away),
                result == null ? null : result.homeWinProbability(),
                result == null ? null : result.home(), result == null ? null : result.away());
    }
}
