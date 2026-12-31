package com.rzs.stats.model.dto;

import java.util.List;

public record WinExpectancyDto(List<Game> games) {
    public record Game(int gameId, Integer nsPk, int weekIndex, int stageIndex,
                       TeamDto homeTeam, TeamDto awayTeam, Integer homeScore, Integer awayScore,
                       boolean simulated, Double homeWinProbability, Side home, Side away) {}

    public record Side(int series, double yardsPerSeries, double firstDownRate, int turnovers) {}
}
