package com.rzs.stats.controller;

import com.rzs.stats.config.CacheNames;
import com.rzs.stats.model.entity.GameEntity;
import com.rzs.stats.model.entity.TeamEntity;
import com.rzs.stats.model.entity.TeamGameStatEntity;
import com.rzs.stats.repository.GameRepository;
import com.rzs.stats.repository.TeamGameStatRepository;
import com.rzs.stats.repository.TeamRepository;
import com.rzs.stats.service.QbStatsService.Stage;
import com.rzs.stats.service.QbStatsWeekWriter;
import com.rzs.stats.service.StatsService;
import com.rzs.stats.service.TeamEfficiencyCalculator;
import com.rzs.stats.service.WinExpectancyCalculator;
import com.rzs.stats.service.WinExpectancyService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.cache.CacheType;
import org.springframework.boot.test.autoconfigure.core.AutoConfigureCache;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.interceptor.SimpleKey;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@DataJpaTest(showSql = false)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@AutoConfigureCache(cacheProvider = CacheType.CAFFEINE)
@EnableCaching
@Import({CacheNames.class, StatsService.class, WinExpectancyService.class, WinExpectancyCalculator.class,
        TeamEfficiencyCalculator.class, QbStatsWeekWriter.class})
class WinExpectancyPersistenceTest {
    @Autowired GameRepository games;
    @Autowired TeamRepository teams;
    @Autowired TeamGameStatRepository stats;
    @Autowired StatsService statsService;
    @Autowired WinExpectancyService winExpectancy;
    @Autowired QbStatsWeekWriter writer;
    @Autowired CacheManager caches;

    private MockMvc mvc;
    private TeamEntity home;
    private TeamEntity away;

    @BeforeEach
    void setUp() {
        stats.deleteAll();
        games.deleteAll();
        teams.deleteAll();
        caches.getCache("winExpectancy").clear();
        caches.getCache("games").clear();
        home = team(1, "LAC");
        away = team(2, "DAL");
        mvc = MockMvcBuilders.standaloneSetup(new StatsController(statsService, null, null, null, winExpectancy)).build();
    }

    @Test
    void returnsOrderedCompletedGamesAndScopesPlayoffsThroughWeekTwentyTwo() throws Exception {
        var missingStats = game(102, 5, home, team(3, "PHI"));
        var weekFive = game(101, 5, home, away);
        var future = game(99, 5, home, away);
        future.setStatus(1);
        games.saveAll(List.of(game(98, 22, home, away), missingStats, future, game(100, 18, home, away),
                weekFive, game(103, 6, home, null), game(104, 23, home, away)));
        stats.saveAll(List.of(row(home, 5, 185, 7), row(away, 5, 185, 8),
                row(home, 18, 220, 7), row(away, 18, 220, 7)));

        mvc.perform(get("/api/win-expectancy").param("season", "3"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.games[*].gameId").value(contains(101, 102)))
                .andExpect(jsonPath("$.games[0].nsPk").value(1101))
                .andExpect(jsonPath("$.games[0].weekIndex").value(5))
                .andExpect(jsonPath("$.games[0].stageIndex").value(1))
                .andExpect(jsonPath("$.games[0].homeTeam.abbrName").value("LAC"))
                .andExpect(jsonPath("$.games[0].awayTeam.teamId").value(2))
                .andExpect(jsonPath("$.games[0].homeScore").value(17))
                .andExpect(jsonPath("$.games[0].awayScore").value(16))
                .andExpect(jsonPath("$.games[0].simulated").value(true))
                .andExpect(jsonPath("$.games[0].homeWinProbability").value(0.5))
                .andExpect(jsonPath("$.games[0].home.series").value(13))
                .andExpect(jsonPath("$.games[0].home.yardsPerSeries").value(185.0 / 13))
                .andExpect(jsonPath("$.games[0].home.firstDownRate").value(10.0 / 13))
                .andExpect(jsonPath("$.games[0].home.turnovers").value(1))
                .andExpect(jsonPath("$.games[0].away.series").value(13))
                .andExpect(jsonPath("$.games[1].homeWinProbability").value(nullValue()))
                .andExpect(jsonPath("$.games[1].home").value(nullValue()))
                .andExpect(jsonPath("$.games[1].away").value(nullValue()));
        mvc.perform(get("/api/win-expectancy").param("season", "3").param("stage", "playoffs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.games[*].gameId").value(contains(100, 98)))
                .andExpect(jsonPath("$.games[0].simulated").value(false))
                .andExpect(jsonPath("$.games[1].homeWinProbability").value(nullValue()));
        mvc.perform(get("/api/win-expectancy").param("season", "3").param("stage", "both"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.games[*].gameId").value(contains(101, 102, 100, 98)));
    }

    @Test
    void rejectsNumericAndUnknownStagesAndNegativeSeasons() throws Exception {
        for (String stage : List.of("1", "preseason")) {
            mvc.perform(get("/api/win-expectancy").param("season", "3").param("stage", stage))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/win-expectancy").param("season", "-1"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void gamesUsesBothBoxScoresForTheSimmedFlag() throws Exception {
        games.saveAll(List.of(game(101, 5, home, away), game(102, 6, home, away), game(103, 7, home, away)));
        stats.saveAll(List.of(row(home, 5, 185, 8), row(away, 5, 200, 7),
                row(home, 6, 185, 7), row(away, 6, 200, 7), row(home, 7, 185, 16)));

        expectSimmed(5, true);
        expectSimmed(6, false);
        expectSimmed(7, false);
    }

    @Test
    void preseasonGamesUsePreseasonBoxScoresWhenWeeksOverlap() throws Exception {
        var preseason = game(100, 0, home, away);
        preseason.setStageIndex(0);
        var preseasonHome = row(home, 0, 185, 0);
        var preseasonAway = row(away, 0, 185, 0);
        preseasonHome.setStageIndex(0);
        preseasonAway.setStageIndex(0);
        games.saveAll(List.of(preseason, game(101, 0, home, away)));
        stats.saveAll(List.of(preseasonHome, preseasonAway, row(home, 0, 185, 0), row(away, 0, 185, 15)));

        expectSimmed(0, true);
        mvc.perform(get("/api/games").param("season", "3").param("week", "0").param("stage", "0"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].simmed").value(false));
    }

    @Test
    void replacingBoxScoresRecomputesCachedWinExpectancyAndGames() throws Exception {
        games.save(game(101, 5, home, away));
        expectSimmed(5, false);
        mvc.perform(get("/api/win-expectancy").param("season", "3"))
                .andExpect(jsonPath("$.games[0].homeWinProbability").value(nullValue()));
        assertWeekResponsesAreCached();

        assertThat(writer.replaceWeek(3, 1, 5, List.of(), List.of(row(home, 5, 185, 8), row(away, 5, 185, 7)))).isTrue();

        expectSimmed(5, true);
        mvc.perform(get("/api/win-expectancy").param("season", "3"))
                .andExpect(jsonPath("$.games[0].homeWinProbability").value(0.5))
                .andExpect(jsonPath("$.games[0].simulated").value(true));
    }

    @Test
    void backfillingCatchesRefreshesTheCachedSimulationFlags() throws Exception {
        games.save(game(101, 5, home, away));
        stats.saveAll(List.of(row(home, 5, 185, null), row(away, 5, 185, 7)));
        expectSimmed(5, false);
        mvc.perform(get("/api/win-expectancy").param("season", "3"))
                .andExpect(jsonPath("$.games[0].simulated").value(false));
        assertWeekResponsesAreCached();

        assertThat(writer.backfillCatchesAllowed(3, 5, Map.of("LAC", 8))).isTrue();

        expectSimmed(5, true);
        mvc.perform(get("/api/win-expectancy").param("season", "3"))
                .andExpect(jsonPath("$.games[0].simulated").value(true));
    }

    private void assertWeekResponsesAreCached() {
        assertThat(caches.getCache("games").get(new SimpleKey(3, 1, 5))).isNotNull();
        assertThat(caches.getCache("winExpectancy").get(new SimpleKey(3, Stage.REGULAR))).isNotNull();
    }

    private void expectSimmed(int week, boolean simmed) throws Exception {
        mvc.perform(get("/api/games").param("season", "3").param("week", String.valueOf(week)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].simmed").value(simmed));
    }

    private TeamEntity team(int id, String abbr) {
        var team = new TeamEntity();
        team.setTeamId(id);
        team.setAbbrName(abbr);
        return teams.save(team);
    }

    private GameEntity game(int id, int week, TeamEntity homeTeam, TeamEntity awayTeam) {
        var game = new GameEntity();
        game.setGameId(id);
        game.setNsPk(id + 1000);
        game.setSeasonIndex(3);
        game.setStageIndex(1);
        game.setWeekIndex(week);
        game.setHomeTeam(homeTeam);
        game.setAwayTeam(awayTeam);
        game.setHomeScore(17);
        game.setAwayScore(16);
        game.setStatus(2);
        game.setSimmed(false);
        return game;
    }

    private TeamGameStatEntity row(TeamEntity team, int week, int yards, Integer catchesAllowed) {
        var row = new TeamGameStatEntity();
        row.setTeam(team);
        row.setSeasonIndex(3);
        row.setStageIndex(1);
        row.setWeekIndex(week);
        row.setTotalYds(yards);
        row.setFirstDowns(10);
        row.setThirdAtt(4);
        row.setThirdConv(2);
        row.setIntsLost(1);
        row.setCatchesAllowed(catchesAllowed);
        return row;
    }
}
