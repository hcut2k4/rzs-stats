package com.rzs.stats.service;

import com.rzs.stats.model.dto.WinExpectancyDto.Side;
import com.rzs.stats.model.entity.TeamGameStatEntity;
import org.springframework.stereotype.Component;

@Component
public class WinExpectancyCalculator {
    private static final double YARDS_PER_SERIES_WEIGHT = 0.27;
    private static final double FIRST_DOWN_RATE_WEIGHT = 12.25;
    private static final double TURNOVER_WEIGHT = 0.745;

    public record Result(double homeWinProbability, Side home, Side away) {
        public double awayWinProbability() { return 1.0 - homeWinProbability; }
    }

    public Result calculate(TeamGameStatEntity homeRow, TeamGameStatEntity awayRow) {
        Side home = side(homeRow);
        Side away = side(awayRow);
        if (home == null || away == null) return null;

        double x = YARDS_PER_SERIES_WEIGHT * (home.yardsPerSeries() - away.yardsPerSeries())
                + FIRST_DOWN_RATE_WEIGHT * (home.firstDownRate() - away.firstDownRate())
                - TURNOVER_WEIGHT * (home.turnovers() - away.turnovers());
        return new Result(1.0 / (1.0 + Math.exp(-x)), home, away);
    }

    private Side side(TeamGameStatEntity row) {
        if (row == null) return null;
        int turnovers = row.getIntsLost() + row.getFumLost();
        int series = row.getFirstDowns() + (row.getThirdAtt() - row.getThirdConv()) + turnovers;
        if (series <= 0) return null;
        return new Side(series, (double) row.getTotalYds() / series, (double) row.getFirstDowns() / series, turnovers);
    }
}
