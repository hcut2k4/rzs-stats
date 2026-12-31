package com.rzs.stats.playoffs;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rzs.stats.config.CacheNames;
import com.rzs.stats.controller.PlayoffsController;
import com.rzs.stats.model.entity.GameEntity;
import com.rzs.stats.model.entity.TeamEntity;
import com.rzs.stats.repository.*;
import com.rzs.stats.service.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.cache.CacheType;
import org.springframework.boot.test.autoconfigure.core.AutoConfigureCache;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@DataJpaTest(showSql = false, properties = {"playoffs.simulations=100", "playoffs.compute-timeout-ms=20"})
@AutoConfigureCache(cacheProvider = CacheType.CAFFEINE)
@EnableCaching
@Import({SyncPipeline.class, SyncSettingsService.class, SyncService.class, QbStatsSyncService.class,
        QbStatsWeekWriter.class, CacheWarmingService.class, StatsService.class, QbStatsService.class,
        QbStatsCalculator.class, TeamEfficiencyService.class, TeamEfficiencyCalculator.class, WinExpectancyCalculator.class, WinExpectancyService.class,
        com.rzs.stats.client.NeonSportzClient.class, LeverageService.class, com.rzs.stats.config.CacheNames.class, com.rzs.stats.service.SyncStatusService.class, com.rzs.stats.playoffs.ComputeGate.class, SeasonStateLoader.class, OddsService.class, SimulationService.class, OddsSnapshotService.class,
        ChampionshipService.class, OddsHistoryService.class,
        com.rzs.stats.controller.PlayoffsChampionshipController.class, com.rzs.stats.controller.PlayoffsOddsHistoryController.class,
        PlayoffsController.class, ClinchService.class, PlayoffPictureService.class, CacheNames.class, EloQueryService.class,
        EloHistoryService.class, EloService.class, EloConfigService.class, OwnerChangeService.class})
class OddsServiceTest {
    @Autowired GameRepository games;
    @Autowired TeamRepository teams;
    @Autowired OddsSnapshotRepository snapshots;
    @Autowired OddsSnapshotService writer;
    @Autowired OddsService odds;
    @Autowired ComputeGate gate;
    @Autowired ChampionshipService championship;
    @Autowired OddsHistoryService history;
    @Autowired SeasonStateLoader loader;
    @Autowired SimulationService simulator;
    @Autowired com.rzs.stats.controller.PlayoffsChampionshipController championshipController;
    @Autowired com.rzs.stats.controller.PlayoffsOddsHistoryController historyController;
    @Autowired EloQueryService elo;
    @Autowired EloConfigService configs;
    @Autowired EloConfigRepository configRows;
    @Autowired SyncStatusService syncStatus;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @Autowired PlayoffsController controller;
    @Autowired CacheManager caches;
    @Autowired com.rzs.stats.config.PlayoffCacheInvalidation invalidation;
    MockMvc http;
    final ObjectMapper json = new ObjectMapper();

    @BeforeEach
    void setup() {
        caches.getCacheNames().forEach(n -> caches.getCache(n).clear());
        http = MockMvcBuilders.standaloneSetup(controller, championshipController, historyController).build();
    }

    void populate(boolean completed) throws Exception {
        var state = SimulationServiceTest.season(true);
        var entities = new HashMap<String, TeamEntity>();
        for (var t : state.teams()) {
            var team = new TeamEntity();
            team.setTeamId(entities.size() + 1);
            team.setAbbrName(t.abbr());
            team.setDisplayName(t.abbr());
            team.setDivision(t.division());
            team.setConference(t.conference());
            entities.put(t.abbr(), teams.save(team));
        }
        int id = 0;
        for (var g : state.completedGames()) {
            var game = new GameEntity();
            game.setSeasonIndex(2); game.setStageIndex(1); game.setWeekIndex(g.week()); game.setGameId(++id);
            game.setHomeTeam(entities.get(g.home())); game.setAwayTeam(entities.get(g.away()));
            game.setStatus(completed || g.week() < 16 ? 2 : 0);
            if (game.getStatus() == 2) { game.setHomeScore(g.homeScore()); game.setAwayScore(g.awayScore()); }
            games.save(game);
        }
        games.flush();
    }

    @Test
    void endpointReturnsFractionsSortedTeamsAndSevenSeedOdds() throws Exception {
        populate(false);
        var response = http.perform(get("/api/playoffs/odds")).andExpect(status().isOk()).andReturn();
        var body = json.readTree(response.getResponse().getContentAsString());
        assertThat(body.get("season").asInt()).isEqualTo(2);
        assertThat(body.get("simulations").asInt()).isEqualTo(100);
        assertThat(body.get("throughWeek").asInt()).isEqualTo(15);
        assertThat(body.get("nextWeek").asInt()).isEqualTo(16);
        assertThat(body.get("computedAt").asText()).isNotBlank();
        for (var conference : body.get("conferences")) {
            double previous = 1, playoffs = 0, one = 0;
            var divisions = new HashMap<String, Double>();
            for (var row : conference.get("teams")) {
                double p = row.get("odds").get("playoffs").asDouble();
                assertThat(p).isBetween(0.0, previous);
                previous = p; playoffs += p;
                one += row.get("odds").get("oneSeed").asDouble();
                divisions.merge(row.get("division").asText(), row.get("odds").get("division").asDouble(), Double::sum);
                assertThat(row.get("seedOdds").size()).isEqualTo(7);
            }
            assertThat(playoffs).isCloseTo(7, within(1e-10));
            assertThat(one).isCloseTo(1, within(1e-10));
            divisions.values().forEach(p -> assertThat(p).isCloseTo(1, within(1e-10)));
        }
        var probabilities = elo.homeWinProbabilities(2);
        elo.upcoming(2, null).forEach(g -> assertThat(probabilities.get(g.gameId())).isEqualTo(g.homeWinProbability()));
        assertThat(snapshots.count()).isZero();
    }

    @Test
    void completedSeasonUsesExactOddsAndSnapshotUpsertPreservesFirstBaseline() throws Exception {
        populate(true);
        var response = odds.odds(2, "madden");
        assertThat(response.simulations()).isZero();
        var state = SimulationServiceTest.season(true);
        var exact = MaddenSeeding.madden27().seed(state.teams(), state.completedGames());
        for (var conference : response.conferences()) for (var row : conference.teams()) {
            var rank = exact.conferences().get(conference.name()).stream().filter(r -> r.teams().contains(row.team().abbrName())).findFirst().orElseThrow();
            assertThat(row.odds().playoffs()).isEqualTo(rank.position() <= 7 ? 1 : 0);
            assertThat(row.odds().oneSeed()).isEqualTo(rank.position() == 1 ? 1 : 0);
        }
        writer.save(response);
        writer.save(new OddsService.Response(2, "madden", 17, null, 99, response.computedAt().plusSeconds(60), response.conferences()));
        var saved = snapshots.findBySeasonAndNextWeek(2, -1);
        assertThat(saved).hasSize(32);
        saved.forEach(row -> {
            assertThat(row.getComputedAt()).isEqualTo(response.computedAt());
            assertThat(row.getRules()).isEqualTo("madden");
            assertThat(row.getSimulations()).isZero();
            assertThat(row.getSeedOdds()).hasSize(7);
        });
        assertThat(odds.odds(2, "nfl").simulations()).isZero();
        writer.save(odds.odds(2, "nfl"));
        assertThat(snapshots.count()).isEqualTo(32);
    }

    @Test
    void oddsCacheIsEvictedByTheSharedResolver() throws Exception {
        populate(false);
        var before = odds.odds(2, "madden");
        games.deleteAllInBatch();
        assertThat(odds.odds(2, "madden")).isSameAs(before);
        new CacheNames().allStatsCaches(caches).resolveCaches(null).forEach(org.springframework.cache.Cache::clear);
        http.perform(get("/api/playoffs/odds?season=2")).andExpect(status().isNotFound());
    }

    @Test
    void eloConfigurationChangesInvalidateOddsAndUseUpdatedHomeField() throws Exception {
        populate(false);
        var before = odds.odds(2, "madden");
        var previous = elo.homeWinProbabilities(2);
        configs.update(new com.rzs.stats.model.dto.EloConfig(1500, 25, 400, true, 28, 250, 0.78));
        var updated = elo.homeWinProbabilities(2);
        assertThat(updated).isNotEqualTo(previous);
        elo.upcoming(2, null).forEach(g -> assertThat(updated.get(g.gameId())).isEqualTo(g.homeWinProbability()));
        assertThat(odds.odds(2, "madden")).isNotSameAs(before);
    }

    @Test
    void unresolvedNflOrderStillReturnsOddsUsingAlphabeticalFallback() throws Exception {
        populate(true);
        games.deleteAllInBatch();
        var entities = new HashMap<String, TeamEntity>();
        teams.findAll().forEach(t -> entities.put(t.getAbbrName(), t));
        var tie = new GameEntity();
        tie.setSeasonIndex(3); tie.setStageIndex(1); tie.setWeekIndex(17); tie.setGameId(1);
        tie.setHomeTeam(entities.get("BUF")); tie.setAwayTeam(entities.get("NE"));
        tie.setStatus(2); tie.setHomeScore(20); tie.setAwayScore(20);
        games.saveAndFlush(tie);
        http.perform(get("/api/playoffs/odds?season=3&rules=nfl")).andExpect(status().isOk());
        http.perform(get("/api/playoffs/odds?season=3&rules=madden")).andExpect(status().isOk());
    }

    @Test
    void championshipEndpointUsesSameBaselineFractionsAndConservesTitles() throws Exception {
        populate(false);
        var before = http.perform(get("/api/playoffs/odds?season=2")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        var response = http.perform(get("/api/playoffs/championship?season=2")).andExpect(status().isOk()).andReturn();
        var body = json.readTree(response.getResponse().getContentAsString());
        assertThat(body.get("simulations").asInt()).isEqualTo(100);
        double champions = 0, finalists = 0, conferenceFinals = 0, previous = 1;
        var baseline = new HashMap<String, Double>();
        odds.odds(2, "madden").conferences().forEach(c -> c.teams().forEach(t -> baseline.put(t.team().abbrName(), t.odds().playoffs())));
        for (var row : body.get("teams")) {
            assertThat(row.get("playoffs").asDouble()).isEqualTo(baseline.get(row.get("team").get("abbrName").asText()));
            assertThat(row.get("champion").asDouble()).isLessThanOrEqualTo(previous);
            previous = row.get("champion").asDouble();
            champions += previous;
            finalists += row.get("final").asDouble();
            conferenceFinals += row.get("conferenceFinal").asDouble();
        }
        assertThat(champions).isCloseTo(1, within(1e-10));
        assertThat(finalists).isCloseTo(2, within(1e-10));
        assertThat(conferenceFinals).isCloseTo(4, within(1e-10));
        caches.getCache("playoffOdds").clear();
        var after = json.readTree(http.perform(get("/api/playoffs/odds?season=2")).andReturn().getResponse().getContentAsString());
        var original = json.readTree(before);
        ((com.fasterxml.jackson.databind.node.ObjectNode) after).remove("computedAt");
        ((com.fasterxml.jackson.databind.node.ObjectNode) original).remove("computedAt");
        assertThat(after).isEqualTo(original);
    }

    @Test
    void completedChampionshipUsesConfiguredCountAndCacheEvictsWithEloAndSharedResolver() throws Exception {
        populate(true);
        var first = championship.championship(2, "madden");
        assertThat(first.simulations()).isEqualTo(100);
        assertThat(championship.championship(2, "madden")).isSameAs(first);
        configs.update(new com.rzs.stats.model.dto.EloConfig(1500, 25, 400, true, 28, 250, 0.78));
        var updated = championship.championship(2, "madden");
        assertThat(updated).isNotSameAs(first);
        assertThat(updated.teams()).isNotEqualTo(first.teams());
        new CacheNames().allStatsCaches(caches).resolveCaches(null).forEach(org.springframework.cache.Cache::clear);
        assertThat(championship.championship(2, "madden")).isNotSameAs(updated);
        http.perform(get("/api/playoffs/championship?season=2&rules=nfl")).andExpect(status().isOk());
        http.perform(get("/api/playoffs/championship?rules=bad")).andExpect(status().isBadRequest());
        http.perform(get("/api/playoffs/championship?season=99")).andExpect(status().isNotFound());
    }

    @Test
    void historyReturnsEmptyOrOrderedSnapshotsAndFiltersTeam() throws Exception {
        populate(false);
        http.perform(get("/api/playoffs/odds/history?season=2")).andExpect(status().isOk()).andExpect(jsonPath("$.snapshots").isEmpty());
        var baseline = odds.odds(2, "madden");
        writer.save(baseline);
        writer.save(new OddsService.Response(2, "madden", 2, 3, 100, baseline.computedAt().minusSeconds(60), baseline.conferences()));
        writer.save(new OddsService.Response(2, "madden", 17, null, 0, baseline.computedAt().plusSeconds(60), baseline.conferences()));
        http.perform(get("/api/playoffs/odds/history?team=buf"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.season").value(2))
                .andExpect(jsonPath("$.snapshots[0].week").value(3))
                .andExpect(jsonPath("$.snapshots[1].week").value(16))
                .andExpect(jsonPath("$.snapshots[2].week").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.snapshots[0].teams.length()").value(1))
                .andExpect(jsonPath("$.snapshots[0].teams[0].team.abbrName").value("BUF"));
        http.perform(get("/api/playoffs/odds/history?season=99")).andExpect(status().isNotFound());
    }

    @Test
    void backfillCreatesEveryEarlierWeekAndNeverOverwritesExistingSnapshot() throws Exception {
        populate(false);
        for (var game : games.findBySeasonIndex(2)) {
            if (game.getWeekIndex() > 3) game.setStatus(0);
        }
        games.flush();
        var existing = odds.historical(loader.loadAtStart(2, 2));
        writer.save(existing);
        http.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/admin/playoffs/odds/backfill?season=2"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.season").value(2))
                .andExpect(jsonPath("$.created").value(4)).andExpect(jsonPath("$.skipped").value(1));
        assertThat(snapshots.count()).isEqualTo(5 * 32);
        assertThat(history.backfill(2)).isEqualTo(new OddsHistoryService.Backfill(2, 0, 5));
        snapshots.findBySeasonAndNextWeek(2, 2).forEach(row -> {
            assertThat(row.getComputedAt()).isEqualTo(existing.computedAt());
            assertThat(row.getSimulations()).isEqualTo(existing.simulations());
            var original = existing.conferences().stream().flatMap(c -> c.teams().stream()).filter(t -> t.team().teamId() == row.getTeamId()).findFirst().orElseThrow();
            assertThat(row.getPlayoffs()).isEqualTo(original.odds().playoffs());
            assertThat(row.getSeedOdds()).isEqualTo(original.seedOdds());
        });
        http.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/admin/playoffs/odds/backfill?season=99"))
                .andExpect(status().isNotFound());
    }

    @Test
    void backfillIncludesPreseasonAndCurrentForecastWhenOnlyWeekZeroIsComplete() throws Exception {
        populate(true);
        games.findBySeasonIndex(2).forEach(g -> { if (g.getWeekIndex() > 0) g.setStatus(0); });
        games.flush();
        assertThat(loader.load(2).throughWeek()).isZero();
        assertThat(loader.loadAtStart(2, 0).completedGames()).isEmpty();
        assertThat(elo.ratingsAtStart(2, 0).teams().values()).allMatch(r -> r == 1500);
        assertThat(history.backfill(2)).isEqualTo(new OddsHistoryService.Backfill(2, 2, 0));
        assertThat(snapshots.findBySeasonAndNextWeek(2, 0)).hasSize(32);
        assertThat(snapshots.findBySeasonAndNextWeek(2, 1)).hasSize(32);
        assertThat(history.backfill(2)).isEqualTo(new OddsHistoryService.Backfill(2, 0, 2));
    }

    @Test
    void warmedDefaultSeasonEntriesServeExplicitSeasonRequests() throws Exception {
        populate(false);
        gate.warm(() -> {
            odds.odds(null, "madden");
            championship.championship(null, "madden");
        });
        var warmedOdds = caches.getCache("playoffOdds").get(odds.cacheKey(2, "madden"), OddsService.Response.class);
        var warmedChampionship = caches.getCache("playoffChampionship").get(new org.springframework.cache.interceptor.SimpleKey(2, "madden"), ChampionshipService.Response.class);
        assertThat(warmedOdds).isNotNull();
        assertThat(warmedChampionship).isNotNull();
        assertThat(odds.odds(2, "madden")).isSameAs(warmedOdds);
        assertThat(championship.championship(2, "madden")).isSameAs(warmedChampionship);
    }

    @Test
    void cachedOddsAndChampionshipBypassSharedCapacityWhileColdComputationsAreRejected() throws Exception {
        populate(false);
        var cachedOdds = odds.odds(2, "madden");
        var cachedChampionship = championship.championship(2, "madden");
        var started = new java.util.concurrent.CountDownLatch(2);
        var finish = new java.util.concurrent.CountDownLatch(1);
        try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var busy = new ArrayList<java.util.concurrent.Future<Boolean>>();
            for (int i = 0; i < 2; i++) busy.add(executor.submit(() -> gate.compute(() -> {
                started.countDown();
                try {
                    if (!finish.await(5, java.util.concurrent.TimeUnit.SECONDS)) throw new AssertionError("Permit was not released");
                } catch (InterruptedException e) { throw new AssertionError(e); }
                return true;
            })));
            try {
                assertThat(started.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
                assertThat(odds.odds(2, "madden")).isSameAs(cachedOdds);
                assertThat(championship.championship(2, "madden")).isSameAs(cachedChampionship);
                assertThatThrownBy(() -> odds.odds(2, "nfl")).isInstanceOf(ComputeGate.BusyException.class);
                assertThatThrownBy(() -> championship.championship(2, "nfl")).isInstanceOf(ComputeGate.BusyException.class);
            } finally {
                finish.countDown();
            }
            for (var task : busy) assertThat(task.get(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        }
    }

    @Test
    void completedGamesSetTitleChancesAndProveEachReachedStage() throws Exception {
        populate(true);
        var state = loader.load(2);
        var seeds = PlayoffPictureService.settledSeeds(state, "madden", List.of()).conferences().values().stream()
                .map(ranks -> ranks.stream().limit(7).map(r -> r.teams().iterator().next()).toList()).toList();
        var first = seeds.getFirst();
        var stages = List.of("playoffs", "round2", "conferenceFinal", "final", "champion");
        var initial = championship.championship(2, "madden");
        assertThat(titleRow(initial, first.getFirst()).proven()).containsExactly("playoffs", "round2");
        assertThat(titleRow(initial, first.getFirst()).round2()).isEqualTo(1);
        assertThat(titleRow(initial, first.get(1)).proven()).containsExactly("playoffs");
        assertThat(initial.teams()).filteredOn(r -> r.playoffs() == 0).isNotEmpty().allSatisfy(r ->
                assertThat(r.proven()).isEqualTo(stages));

        var members = new HashMap<String, TeamEntity>();
        teams.findAll().forEach(team -> members.put(team.getAbbrName(), team));
        playoffGame(18, members.get(first.get(6)), members.get(first.get(1)), 31, 10);
        var mid = liveChampionship();
        var loser = titleRow(mid, first.get(1));
        assertThat(loser.playoffs()).isEqualTo(1);
        assertThat(List.of(loser.round2(), loser.conferenceFinal(), loser.finalCount(), loser.champion()))
                .containsOnly(0.0);
        assertThat(loser.proven()).isEqualTo(stages);
        var winner = titleRow(mid, first.get(6));
        assertThat(winner.round2()).isEqualTo(1);
        assertThat(winner.champion()).isBetween(0.0, 1.0).isNotIn(0.0, 1.0);
        assertThat(winner.proven()).containsExactly("playoffs", "round2");
        assertThat(mid.teams().stream().mapToDouble(ChampionshipService.Row::champion).sum()).isCloseTo(1, within(1e-12));

        for (var conference : seeds) {
            for (int i = 1; i <= 3; i++) {
                if (conference == first && i == 1) continue;
                playoffGame(18, members.get(conference.get(i)), members.get(conference.get(7 - i)), 31, 10);
            }
            playoffGame(19, members.get(conference.getFirst()), members.get(conference.get(conference == first ? 6 : 3)), 31, 10);
            playoffGame(19, members.get(conference.get(conference == first ? 2 : 1)), members.get(conference.get(conference == first ? 3 : 2)), 31, 10);
            playoffGame(20, members.get(conference.getFirst()), members.get(conference.get(conference == first ? 2 : 1)), 31, 10);
        }
        var runnerUp = seeds.getLast().getFirst();
        var finalists = liveChampionship();
        assertThat(titleRow(finalists, runnerUp).proven()).containsExactly("playoffs", "round2", "conferenceFinal", "final");
        assertThat(titleRow(finalists, runnerUp).champion()).isPositive().isLessThan(1);
        playoffGame(22, members.get(first.getFirst()), members.get(runnerUp), 10, 31);
        var finished = liveChampionship();
        assertThat(finished.teams().getFirst().team().abbrName()).isEqualTo(runnerUp);
        assertThat(finished.teams().getFirst().champion()).isEqualTo(1);
        assertThat(finished.teams().subList(1, finished.teams().size())).allSatisfy(r -> assertThat(r.champion()).isZero());
        assertThat(finished.teams()).allSatisfy(r -> assertThat(r.proven()).isEqualTo(stages));
        assertThat(finished.teams().stream().mapToDouble(ChampionshipService.Row::champion).sum()).isEqualTo(1);
    }

    @Test
    void regularSeasonTitleEstimatesHaveNoProvenStages() throws Exception {
        populate(false);
        assertThat(championship.championship(2, "madden").teams()).allSatisfy(row -> assertThat(row.proven()).isEmpty());
    }

    @Test
    void unfinishedRoundsUseCurrentEloAfterPlayoffResults() throws Exception {
        populate(true);
        var state = loader.load(2);
        var settled = PlayoffPictureService.settledSeeds(state, "madden", List.of());
        var field = settled.conferences().values().iterator().next().stream()
                .map(r -> r.teams().iterator().next()).toList();
        var members = new HashMap<String, TeamEntity>();
        teams.findAll().forEach(team -> members.put(team.getAbbrName(), team));
        var before = elo.currentRatings(2);
        playoffGame(18, members.get(field.get(1)), members.get(field.get(6)), 0, 70);
        liveChampionship();
        var actual = odds.baseline(2, "madden");
        var current = elo.currentRatings(2);
        var matchups = PlayoffPictureService.playoffGames(state, games).matchups();
        for (var ratings : List.of(before, current)) {
            var expected = simulator.championship(state, Map.of(), actual.baseline().simulations(), OddsService.seed(state, "madden"),
                    SimulationService.Rules.MADDEN, (home, away, neutral) -> elo.winProbability(ratings,
                            state.identities().get(home).teamId(), state.identities().get(away).teamId(), neutral), settled, matchups);
            if (ratings == current) assertThat(actual.teams()).isEqualTo(expected.teams());
            else assertThat(actual.teams()).isNotEqualTo(expected.teams());
        }
    }

    private ChampionshipService.Response liveChampionship() {
        games.flush();
        caches.getCacheNames().forEach(n -> caches.getCache(n).clear());
        return championship.championship(2, "madden");
    }

    private ChampionshipService.Row titleRow(ChampionshipService.Response response, String team) {
        return response.teams().stream().filter(r -> r.team().abbrName().equals(team)).findFirst().orElseThrow();
    }

    private void playoffGame(int week, TeamEntity home, TeamEntity away, int homeScore, int awayScore) {
        var game = new GameEntity();
        game.setGameId(1000 + (int) games.count()); game.setSeasonIndex(2); game.setStageIndex(1);
        game.setWeekIndex(week); game.setStatus(2);
        game.setHomeTeam(home); game.setAwayTeam(away);
        game.setHomeScore(homeScore); game.setAwayScore(awayScore); games.save(game);
    }

    @Test
    void snapshotsStorePrivateProvenanceForLiveAndBackfilledForecasts() throws Exception {
        populate(false);
        writer.save(odds.odds(2, "madden"));
        assertThat(snapshots.findAll()).allSatisfy(row -> {
            assertThat(row.getOrigin()).isEqualTo("live");
            assertThat(row.getModelVersion()).isNotBlank();
            assertThat(row.getEloConfigHash()).hasSize(64);
            assertThat(row.getInputFingerprint()).hasSize(64);
        });
        writer.saveIfAbsent(2, 0, () -> odds.historical(loader.loadAtStart(2, 0)));
        assertThat(snapshots.findBySeasonAndNextWeek(2, 0)).allSatisfy(row -> assertThat(row.getOrigin()).isEqualTo("backfill"));
        var response = http.perform(get("/api/playoffs/odds/history?season=2")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(response).doesNotContain("modelVersion", "eloConfigHash", "inputFingerprint", "origin");
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"live", "backfill"})
    @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED)
    void inputChangesDuringComputationCannotRelabelSnapshotProvenance(String origin) throws Exception {
        try {
            populate(false);
            var originalConfig = configs.get();
            var originalFingerprint = syncStatus.fingerprint(2);
            Runnable changeInputs = () -> {
                assertThat(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
                var config = configRows.findById(1L).orElseGet(com.rzs.stats.model.entity.EloConfigEntity::new);
                config.update(new com.rzs.stats.model.dto.EloConfig(1500, 37, 400, true, 28, 0, .78));
                configRows.saveAndFlush(config);
                var game = games.findBySeasonIndex(2).getFirst();
                game.setHomeScore(79); games.saveAndFlush(game);
            };
            var changingSimulator = new SimulationService() {
                @Override public Championship championship(SeasonStateLoader.State state, Map<Integer, Double> probabilities,
                        int count, long seed, Rules rules, PlayoffProbability probability, PlayoffSeeding.Result settled, List<PlayoffPictureService.Matchup> matchups) {
                    changeInputs.run();
                    return super.championship(state, probabilities, count, seed, rules, probability, settled, matchups);
                }
                @Override public Simulation simulate(SeasonStateLoader.State state, Map<Integer, Double> probabilities,
                        Map<Integer, Outcome> forced, int count, long seed, Rules rules) {
                    changeInputs.run();
                    return super.simulate(state, probabilities, forced, count, seed, rules);
                }
            };
            var service = new OddsService(loader, elo, changingSimulator, 100, caches, gate, invalidation);
            service.configureInputs(syncStatus, transactions, games);
            if (origin.equals("live")) writer.save(service.odds(2, "madden"));
            else assertThat(writer.saveIfAbsent(2, 0, () -> service.historical(loader.loadAtStart(2, 0)))).isTrue();
            assertThat(syncStatus.fingerprint(2)).isNotEqualTo(originalFingerprint);
            assertThat(snapshots.findAll()).hasSize(32).allSatisfy(row -> {
                assertThat(row.getEloConfigHash()).isEqualTo(SyncStatusService.hash(originalConfig.toString()));
                assertThat(row.getInputFingerprint()).isEqualTo(originalFingerprint);
                assertThat(row.getModelVersion()).isEqualTo(com.rzs.stats.model.entity.OddsSnapshotEntity.MODEL_VERSION);
                assertThat(row.getOrigin()).isEqualTo(origin);
            });
        } finally {
            snapshots.deleteAll(); games.deleteAll(); teams.deleteAll();
            configs.update(com.rzs.stats.model.dto.EloConfig.defaults());
            caches.getCacheNames().forEach(name -> caches.getCache(name).clear());
        }
    }

    @Test
    void cachedForecastKeepsOriginalProvenanceWhenInputsChangeBeforeSaving() throws Exception {
        populate(false);
        var response = odds.odds(2, "madden");
        var provenance = response.provenance();
        assertThat(provenance).isNotNull();
        configs.update(new com.rzs.stats.model.dto.EloConfig(1500, 35, 400, true, 28, 0, .78));
        var game = games.findBySeasonIndex(2).getFirst();
        game.setHomeScore(77); games.saveAndFlush(game);
        writer.save(response);
        assertThat(snapshots.findAll()).allSatisfy(row -> {
            assertThat(row.getEloConfigHash()).isEqualTo(provenance.eloConfigHash());
            assertThat(row.getInputFingerprint()).isEqualTo(provenance.inputFingerprint());
            assertThat(row.getModelVersion()).isEqualTo(provenance.modelVersion());
        });
        var fresh = odds.odds(2, "madden");
        assertThat(fresh.provenance().eloConfigHash()).isNotEqualTo(provenance.eloConfigHash());
        assertThat(fresh.provenance().inputFingerprint()).isNotEqualTo(provenance.inputFingerprint());
        assertThat(writer.saveIfAbsent(2, 0, () -> {
            var historical = odds.historical(loader.loadAtStart(2, 0));
            configs.update(com.rzs.stats.model.dto.EloConfig.defaults());
            return historical;
        })).isTrue();
        assertThat(snapshots.findBySeasonAndNextWeek(2, 0)).allSatisfy(row ->
                assertThat(row.getEloConfigHash()).isEqualTo(fresh.provenance().eloConfigHash()));
        assertThat(json.copy().findAndRegisterModules().writeValueAsString(response)).doesNotContain("provenance", "eloConfigHash", "inputFingerprint", "modelVersion");
    }

    @Test
    void historicalChampionshipUsesRequestedSeasonRatingsEvenWithANewerSeason() throws Exception {
        populate(true);
        var original = championship.championship(2, "madden");
        var selected = elo.currentRatings(2);
        var team = teams.findAll().getFirst();
        var opponent = teams.findAll().get(1);
        for (int week = 0; week < 18; week++) {
            var game = new GameEntity();
            game.setGameId(1000 + week); game.setSeasonIndex(3); game.setStageIndex(1);
            game.setWeekIndex(week); game.setStatus(2); game.setHomeTeam(team); game.setAwayTeam(opponent);
            game.setHomeScore(70); game.setAwayScore(0); games.save(game);
        }
        games.flush();
        caches.getCache("eloHistory").clear();
        caches.getCache("playoffChampionship").clear();
        assertThat(elo.currentRatings().teams().get(team.getTeamId()))
                .isGreaterThan(selected.teams().get(team.getTeamId()) + 100);
        assertThat(elo.currentRatings(2)).isEqualTo(selected);
        assertThat(championship.championship(2, "madden").teams()).isEqualTo(original.teams());
    }

    @Test
    void backfillUsesExistingAdminTokenGateAndAllowsUnsetToken() throws Exception {
        populate(false);
        for (var game : games.findBySeasonIndex(2)) if (game.getWeekIndex() > 0) game.setStatus(0);
        games.flush();
        var gated = MockMvcBuilders.standaloneSetup(historyController)
                .addFilters(new com.rzs.stats.config.AdminTokenFilter("secret")).build();
        var request = org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/admin/playoffs/odds/backfill?season=2");
        gated.perform(request).andExpect(status().isUnauthorized());
        gated.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/admin/playoffs/odds/backfill?season=2")
                .header("X-Admin-Token", "wrong")).andExpect(status().isUnauthorized());
        gated.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/admin/playoffs/odds/backfill?season=2")
                .header("X-Admin-Token", "secret")).andExpect(status().isOk()).andExpect(jsonPath("$.created").value(2));
        var open = MockMvcBuilders.standaloneSetup(historyController)
                .addFilters(new com.rzs.stats.config.AdminTokenFilter("")).build();
        open.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/admin/playoffs/odds/backfill?season=2"))
                .andExpect(status().isOk());
    }

    @Test
    void firstWeekBackfillWorksWithoutAnyCompletedGamesAndKeepsStoredGameIdentity() throws Exception {
        populate(true);
        for (var game : games.findBySeasonIndex(2)) {
            if (game.getWeekIndex() == 0) game.setWeekIndex(1);
            if (game.getWeekIndex() > 1) game.setStatus(0);
        }
        games.flush();
        var state = loader.loadAtStart(2, 1);
        assertThat(state.completedGames()).isEmpty();
        assertThat(state.nextWeek()).isEqualTo(1);
        assertThat(state.remainingGames()).hasSize(272);
        var stored = games.findBySeasonIndex(2);
        for (var remaining : state.remainingGames()) {
            var game = stored.stream().filter(g -> g.getGameId() == remaining.gameId()).findFirst().orElseThrow();
            assertThat(remaining.homeTeamId()).isEqualTo(game.getHomeTeam().getTeamId());
            assertThat(remaining.awayTeamId()).isEqualTo(game.getAwayTeam().getTeamId());
        }
        assertThat(elo.ratingsAtStart(2, 1).teams().values()).allMatch(r -> r == 1500);
        assertThat(history.backfill(2)).isEqualTo(new OddsHistoryService.Backfill(2, 3, 0));
        assertThat(snapshots.findBySeasonAndNextWeek(2, 1)).hasSize(32);
    }

    @Test
    @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED)
    void backfillComputesBeforeAcquiringTheWriterLockOrOpeningATransaction() {
        try {
            var team = new EloService.Team(999, "TEST", "Test");
            var row = new OddsService.Row(team, "East", 0, 0, 0, new OddsService.Odds(.5, .2, .1),
                    java.util.Collections.nCopies(7, 0.0));
            var response = new OddsService.Response(99, "madden", null, 0, 100, java.time.Instant.now(),
                    List.of(new OddsService.Conference("AFC", List.of(row))));
            assertThat(writer.saveIfAbsent(99, 0, () -> {
                assertThat(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
                assertThat(Thread.holdsLock(writer)).isFalse();
                return response;
            })).isTrue();
            assertThat(snapshots.findBySeasonAndNextWeek(99, 0)).hasSize(1);
            assertThat(writer.saveIfAbsent(99, 0, () -> { throw new AssertionError("Existing snapshot must skip computation"); })).isFalse();
        } finally {
            snapshots.deleteAll(snapshots.findBySeasonAndNextWeek(99, 0));
        }
    }

    @Test
    void historicalOddsUseEarlierEloInsteadOfLaterRatings() throws Exception {
        populate(true);
        var state = loader.loadAtStart(2, 1);
        var early = elo.ratingsAtStart(2, 1);
        var latest = elo.currentRatings();
        assertThat(early.teams()).isNotEqualTo(latest.teams());
        var currentProbabilities = new HashMap<Integer, Double>();
        state.remainingGames().forEach(g -> currentProbabilities.put(g.gameId(), elo.winProbability(latest, g.homeTeamId(), g.awayTeamId(), false)));
        var wrong = simulator.simulate(state, currentProbabilities, Map.of(), 100, OddsService.seed(state, "madden"), SimulationService.Rules.MADDEN);
        var historical = odds.historical(state);
        assertThat(historical.conferences().stream().flatMap(c -> c.teams().stream())
                .anyMatch(t -> t.odds().playoffs() != wrong.teams().get(t.team().abbrName()).playoffs() / 100.0)).isTrue();
        var expectedProbabilities = new HashMap<Integer, Double>();
        state.remainingGames().forEach(g -> expectedProbabilities.put(g.gameId(), elo.winProbability(early, g.homeTeamId(), g.awayTeamId(), false)));
        var expected = simulator.simulate(state, expectedProbabilities, Map.of(), 100, OddsService.seed(state, "madden"), SimulationService.Rules.MADDEN);
        historical.conferences().forEach(c -> c.teams().forEach(t ->
                assertThat(t.odds().playoffs()).isEqualTo(expected.teams().get(t.team().abbrName()).playoffs() / 100.0)));
    }

    @Test
    void invalidRulesAndMissingSeasonReturnContractStatuses() throws Exception {
        http.perform(get("/api/playoffs/odds?rules=unknown")).andExpect(status().isBadRequest());
        http.perform(get("/api/playoffs/odds?season=99")).andExpect(status().isNotFound());
    }
}
