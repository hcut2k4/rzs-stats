package com.rzs.stats.playoffs;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rzs.stats.config.CacheNames;
import com.rzs.stats.controller.PlayoffsController;
import com.rzs.stats.model.entity.GameEntity;
import com.rzs.stats.model.entity.TeamEntity;
import com.rzs.stats.repository.GameRepository;
import com.rzs.stats.repository.TeamRepository;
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

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@DataJpaTest(showSql = false, properties = {"playoffs.simulations=100", "playoffs.nfl-comparison=true"})
@AutoConfigureCache(cacheProvider = CacheType.CAFFEINE)
@EnableCaching
@Import({com.rzs.stats.config.CacheNames.class, com.rzs.stats.playoffs.ComputeGate.class, SeasonStateLoader.class, PlayoffPictureService.class, PlayoffsController.class, CacheNames.class, OddsService.class, SimulationService.class, ClinchService.class,
        com.rzs.stats.service.EloQueryService.class, com.rzs.stats.service.EloHistoryService.class,
        com.rzs.stats.service.EloService.class, com.rzs.stats.service.EloConfigService.class,
        com.rzs.stats.service.OwnerChangeService.class})
class PlayoffPictureTest {
    record Fixture(List<PlayoffSeeding.Team> teams, List<PlayoffSeeding.Game> games,
                   Map<String, List<String>> maddenSeeds) {}

    @Autowired GameRepository games;
    @Autowired TeamRepository teams;
    @Autowired SeasonStateLoader loader;
    @Autowired PlayoffsController controller;
    @Autowired CacheManager caches;
    @Autowired com.rzs.stats.config.PlayoffCacheInvalidation invalidation;
    @Autowired OddsService odds;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @Autowired com.rzs.stats.service.EloQueryService elo;
    private final ObjectMapper json = new ObjectMapper();
    private MockMvc http;
    private Map<String, Fixture> fixtures;

    @BeforeEach
    void setUp() throws Exception {
        caches.getCacheNames().forEach(name -> caches.getCache(name).clear());
        http = MockMvcBuilders.standaloneSetup(controller).build();
        try (var input = getClass().getResourceAsStream("/playoffs/rzs-seasons.json")) {
            fixtures = json.readValue(input, new TypeReference<>() {});
        }
    }

    @Test
    void comparisonIsSkippedByDefaultAndExplicitNflStillWorks() throws Exception {
        seed(1, fixtures.get("104"));
        var service = new PlayoffPictureService(loader, odds, games);
        var state = loader.load(1);
        try (var seeding = org.mockito.Mockito.mockStatic(PlayoffSeeding.class, org.mockito.Mockito.CALLS_REAL_METHODS)) {
            var result = service.picture(1, "madden");
            seeding.verify(() -> PlayoffSeeding.seedForPicture(state.teams(), state.completedGames()), org.mockito.Mockito.never());
            assertThat(result.conferences()).allSatisfy(c ->
                    assertThat(java.util.stream.Stream.concat(c.seeds().stream(), c.hunt().stream()))
                            .allSatisfy(r -> assertThat(r.otherRulesSeed()).isNull()));
            service.picture(1, "nfl");
            seeding.verify(() -> PlayoffSeeding.seedForPicture(state.teams(), state.completedGames()));
        }
        org.springframework.test.util.ReflectionTestUtils.setField(service, "nflComparison", true);
        try (var seeding = org.mockito.Mockito.mockStatic(PlayoffSeeding.class, org.mockito.Mockito.CALLS_REAL_METHODS)) {
            var result = service.picture(1, "madden");
            seeding.verify(() -> PlayoffSeeding.seedForPicture(state.teams(), state.completedGames()));
            assertThat(result.conferences()).anySatisfy(c ->
                    assertThat(c.seeds()).anySatisfy(r -> assertThat(r.otherRulesSeed()).isNotNull()));
        }
    }

    @Test
    void historicalPicturesMatchMaddenFieldsAndUseZeroBasedSeasonIndices() throws Exception {
        for (var entry : fixtures.entrySet()) {
            int season = Integer.parseInt(entry.getKey()) - 103;
            seed(season, entry.getValue());
            var picture = picture("?season=" + season);
            assertThat(picture.get("season").asInt()).isEqualTo(season);
            assertThat(picture.get("rules").asText()).isEqualTo("madden");
            assertThat(picture.get("gamesPlayed").asInt()).isEqualTo(entry.getValue().games().size());
            assertThat(picture.get("gamesRemaining").asInt()).isZero();
            assertThat(picture.get("throughWeek").asInt()).isEqualTo(17);
            assertThat(picture.get("nextWeek").isNull()).isTrue();
            for (var conference : picture.get("conferences")) {
                assertThat(abbreviations(conference.get("seeds")))
                        .containsExactlyElementsOf(entry.getValue().maddenSeeds().get(conference.get("name").asText()));
                assertThat(conference.get("hunt").size()).isEqualTo(9);
                for (int i = 0; i < 7; i++) {
                    var row = conference.get("seeds").get(i);
                    assertThat(row.get("seed").asInt()).isEqualTo(i + 1);
                    assertThat(row.get("seedSource").asText()).isEqualTo("engine");
                    assertThat(row.has("rank")).isFalse();
                    assertThat(row.get("divisionWinner").asBoolean()).isEqualTo(i < 4);
                    assertThat(row.get("team").get("teamId").isInt()).isTrue();
                    assertThat(row.get("team").get("displayName").asText()).isNotBlank();
                }
                for (int i = 0; i < 9; i++) {
                    assertThat(conference.get("hunt").get(i).get("rank").asInt()).isEqualTo(i + 8);
                    assertThat(conference.get("hunt").get(i).has("seed")).isFalse();
                }
            }
        }
        assertThat(picture("").get("season").asInt()).isEqualTo(1);
    }

    @Test
    void divisionRankFollowsDivisionTiebreakersEvenWhenWildCardOrderDiffers() throws Exception {
        var clubs = List.of(new PlayoffSeeding.Team("A", "AFC", "East"), new PlayoffSeeding.Team("B", "AFC", "East"),
                new PlayoffSeeding.Team("W", "AFC", "East"), new PlayoffSeeding.Team("C", "AFC", "West"),
                new PlayoffSeeding.Team("X", "AFC", "West"), new PlayoffSeeding.Team("L", "AFC", "West"));
        var schedule = List.of(new PlayoffSeeding.Game(0, "A", "B", 21, 14), new PlayoffSeeding.Game(1, "B", "C", 21, 14),
                new PlayoffSeeding.Game(2, "B", "C", 21, 14), new PlayoffSeeding.Game(3, "C", "A", 21, 14),
                new PlayoffSeeding.Game(4, "C", "A", 21, 14), new PlayoffSeeding.Game(5, "W", "B", 21, 14),
                new PlayoffSeeding.Game(6, "A", "L", 21, 14), new PlayoffSeeding.Game(7, "X", "L", 21, 14));
        seed(0, new Fixture(clubs, schedule, Map.of()));

        var picture = picture("?season=0");
        assertThat(row(picture, "B").get("seed").asInt()).isLessThan(row(picture, "A").get("seed").asInt());
        assertThat(row(picture, "A").get("divisionRank").asInt()).isEqualTo(2);
        assertThat(row(picture, "B").get("divisionRank").asInt()).isEqualTo(3);
    }

    @Test
    void regularSeasonPictureHasNoPlayoffGames() throws Exception {
        var entities = seed(0, fixtures.get("103"));
        save(1000, 0, 1, 17, 0, entities.get("BUF"), entities.get("NYG"), null, null);
        assertThat(picture("?season=0").get("playoffGames").isEmpty()).isTrue();
    }

    @Test
    void playoffGamesIncludeRoundPairingsAndHideUnfinishedScores() throws Exception {
        var entities = seed(0, fixtures.get("103"));
        var before = picture("?season=0");
        save(1000, 0, 1, 18, 2, entities.get("BUF"), entities.get("MIA"), 24, 17);
        save(1001, 0, 1, 19, 3, entities.get("NYG"), entities.get("DAL"), 30, 20);
        save(1002, 0, 1, 20, 1, entities.get("BUF"), entities.get("MIA"), 7, 3);
        save(1003, 0, 1, 22, 0, entities.get("BUF"), entities.get("NYG"), null, null);
        save(1004, 0, 1, 18, 0, null, entities.get("MIA"), null, null);
        save(1005, 0, 1, 18, 0, entities.get("BUF"), null, null, null);
        var placeholder = new TeamEntity();
        placeholder.setTeamId(1000); placeholder.setAbbrName("TBD"); placeholder.setDisplayName("TBD");
        teams.saveAndFlush(placeholder);
        save(1006, 0, 1, 19, 0, placeholder, entities.get("NYG"), null, null);
        save(1007, 0, 1, 19, 0, entities.get("NYG"), placeholder, null, null);
        save(1008, 0, 1, 21, 2, entities.get("BUF"), entities.get("NYG"), 24, 17);
        save(1009, 0, 0, 18, 2, entities.get("BUF"), entities.get("NYG"), 24, 17);
        save(1010, 1, 1, 18, 2, entities.get("BUF"), entities.get("NYG"), 24, 17);
        var response = picture("?season=0");
        var rows = response.get("playoffGames");
        assertThat(rows.size()).isEqualTo(4);
        assertThat(rows.get(0).get("round").asText()).isEqualTo("WILD_CARD");
        assertThat(rows.get(1).get("round").asText()).isEqualTo("DIVISIONAL");
        assertThat(rows.get(2).get("round").asText()).isEqualTo("CONFERENCE");
        assertThat(rows.get(3).get("round").asText()).isEqualTo("SUPER_BOWL");
        assertThat(rows.get(0).get("conference").asText()).isEqualTo("AFC");
        assertThat(rows.get(1).get("conference").asText()).isEqualTo("NFC");
        assertThat(rows.get(3).get("conference").isNull()).isTrue();
        assertThat(rows.get(0).get("home")).isEqualTo(row(before, "BUF").get("team"));
        assertThat(rows.get(0).get("away")).isEqualTo(row(before, "MIA").get("team"));
        assertThat(rows.get(0).get("final").asBoolean()).isTrue();
        assertThat(rows.get(0).get("homeScore").asInt()).isEqualTo(24);
        assertThat(rows.get(0).get("awayScore").asInt()).isEqualTo(17);
        assertThat(rows.get(1).get("final").asBoolean()).isTrue();
        for (int i : List.of(2, 3)) {
            assertThat(rows.get(i).get("final").asBoolean()).isFalse();
            assertThat(rows.get(i).get("homeScore").isNull()).isTrue();
            assertThat(rows.get(i).get("awayScore").isNull()).isTrue();
        }
    }

    @Test
    void actualPlayoffPairingsPromoteTeamsAndRenumberTheHunt() throws Exception {
        var entities = seed(0, fixtures.get("103"));
        var before = picture("?season=0");
        var conference = before.get("conferences").get(0);
        var engine = abbreviations(conference.get("seeds"));
        var oldHunt = abbreviations(conference.get("hunt"));
        String promoted = oldHunt.getFirst();
        String displaced = engine.getLast();
        var engineClinch = http.perform(get("/api/playoffs/clinch?season=0")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        caches.getCache("playoffClinch").clear();
        save(1000, 0, 1, 18, 2, entities.get(engine.get(1)), entities.get(promoted), 24, 17);
        save(1001, 0, 1, 18, 2, entities.get(engine.get(2)), entities.get(engine.get(5)), 24, 17);
        save(1002, 0, 1, 18, 2, entities.get(engine.get(3)), entities.get(engine.get(4)), 24, 17);
        save(1003, 0, 1, 19, 0, entities.get(engine.get(0)), entities.get(engine.get(3)), null, null);
        save(1004, 0, 1, 19, 0, entities.get(engine.get(1)), entities.get(engine.get(2)), null, null);
        var after = picture("?season=0");
        var actual = after.get("conferences").get(0);
        var expected = new ArrayList<>(engine);
        expected.set(6, promoted);
        assertThat(abbreviations(actual.get("seeds"))).isEqualTo(expected);
        var expectedHunt = new ArrayList<>(oldHunt);
        expectedHunt.remove(promoted);
        expectedHunt.addFirst(displaced);
        assertThat(abbreviations(actual.get("hunt"))).isEqualTo(expectedHunt);
        for (var seed : actual.get("seeds")) assertThat(seed.get("seedSource").asText()).isEqualTo("confirmed");
        for (int i = 0; i < actual.get("hunt").size(); i++) {
            var hunt = actual.get("hunt").get(i);
            assertThat(hunt.get("rank").asInt()).isEqualTo(i + 8);
            assertThat(hunt.has("seedSource")).isFalse();
        }
        for (String team : List.of(promoted, displaced)) {
            assertThat(row(after, team).get("otherRulesSeed").isNull()).isTrue();
            assertThat(row(after, team).get("reasons").get(0).asText()).contains("actual playoff matchups");
            assertThat(row(after, team).get("divisionWinner").asBoolean()).isFalse();
        }
        assertThat(row(after, oldHunt.get(1)).get("reasons")).isEqualTo(row(before, oldHunt.get(1)).get("reasons"));
        var clinch = json.readTree(http.perform(get("/api/playoffs/clinch?season=0")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        for (String team : List.of(promoted, displaced, engine.getFirst(), engine.get(1))) {
            int seed = row(after, team).path("seed").asInt(8);
            var marker = java.util.stream.StreamSupport.stream(clinch.get("teams").spliterator(), false)
                    .filter(r -> r.get("team").get("abbrName").asText().equals(team))
                    .findFirst().orElseThrow();
            assertSeedMarks(marker, seed);
            assertThat(marker.path("playoffs").asText()).as(team + " playoffs").isEqualTo(seed <= 7 ? "clinched" : "eliminated");
            assertThat(marker.path("division").asText()).as(team + " division").isEqualTo(seed <= 4 ? "clinched" : "eliminated");
            assertThat(marker.path("oneSeed").asText()).as(team + " first seed").isEqualTo(seed == 1 ? "clinched" : "eliminated");
        }
        invalidation.changed();
        var forecast = odds.odds(0, "madden").conferences().getFirst().teams();
        var baseline = odds.baseline(0, "madden");
        for (var row : forecast) {
            String team = row.team().abbrName();
            int seed = row(after, team).path("seed").asInt(8);
            var expectedOdds = new ArrayList<Double>();
            for (int i = 1; i <= 7; i++) expectedOdds.add(i == seed ? 1.0 : 0.0);
            assertThat(row.seedOdds()).as(team + " seed odds").isEqualTo(expectedOdds);
            assertThat(row.odds()).as(team + " odds").isEqualTo(new OddsService.Odds(seed <= 7 ? 1 : 0, seed <= 4 ? 1 : 0, seed == 1 ? 1 : 0));
            var byRecord = baseline.baseline().allWins().get(team).values().iterator().next();
            assertThat(byRecord.playoffs()).as(team + " by final record").isEqualTo(seed <= 7 ? byRecord.simulations() : 0);
        }
        assertThat(baseline.teams().get(promoted).round2()).isZero();
        assertThat(baseline.teams().get(displaced).round2()).isZero();
        save(1005, 0, 1, 19, 0, entities.get(engine.get(0)), entities.get(promoted), null, null);
        caches.getCache("playoffClinch").clear();
        http.perform(get("/api/playoffs/clinch?season=0")).andExpect(status().isOk()).andExpect(content().json(engineClinch));
    }

    @Test
    void statusFourGamesProvidePairingEvidenceWithoutTreatingTheirScoresAsResults() throws Exception {
        var entities = seed(0, fixtures.get("103"));
        var before = picture("?season=0");
        var engine = abbreviations(before.get("conferences").get(0).get("seeds"));
        for (int i = 1; i <= 3; i++) {
            save(1000 + i, 0, 1, 18, 4, entities.get(engine.get(i)), entities.get(engine.get(7 - i)), 24, 17);
        }
        var after = picture("?season=0");
        for (var seed : after.get("conferences").get(0).get("seeds")) {
            assertThat(seed.get("seedSource").asText()).isEqualTo("inferred");
        }
        for (var game : after.get("playoffGames")) {
            assertThat(game.get("final").asBoolean()).isFalse();
            assertThat(game.get("homeScore").isNull()).isTrue();
            assertThat(game.get("awayScore").isNull()).isTrue();
        }
    }

    @Test
    void completedPlayoffGamesWithMissingScoresProvideOnlyPairingEvidence() throws Exception {
        var entities = seed(0, fixtures.get("103"));
        var engine = abbreviations(picture("?season=0").get("conferences").get(0).get("seeds"));
        save(1001, 0, 1, 18, 2, entities.get(engine.get(1)), entities.get(engine.get(6)), null, 17);
        save(1002, 0, 1, 18, 3, entities.get(engine.get(2)), entities.get(engine.get(5)), 24, null);
        save(1003, 0, 1, 18, 2, entities.get(engine.get(3)), entities.get(engine.get(4)), null, null);
        var after = picture("?season=0");
        for (var game : after.get("playoffGames")) {
            assertThat(game.get("final").asBoolean()).isFalse();
            assertThat(game.get("homeScore").isNull()).isTrue();
            assertThat(game.get("awayScore").isNull()).isTrue();
        }
        for (var row : after.get("conferences").get(0).get("seeds")) {
            assertThat(row.get("seedSource").asText()).isEqualTo("inferred");
        }
    }

    @Test
    void playoffSyncInvalidationClearsTheCachedPictureAfterCommit() throws Exception {
        seed(0, fixtures.get("103"));
        odds.odds(0, "madden");
        picture("?season=0");
        var cache = caches.getCache("playoffPicture");
        assertThat(((com.github.benmanes.caffeine.cache.Cache<?, ?>) cache.getNativeCache()).estimatedSize()).isPositive();
        var transaction = new org.springframework.transaction.support.TransactionTemplate(transactions);
        transaction.setPropagationBehavior(org.springframework.transaction.TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        transaction.executeWithoutResult(status -> invalidation.changed());
        assertThat(((com.github.benmanes.caffeine.cache.Cache<?, ?>) cache.getNativeCache()).estimatedSize()).isZero();
    }

    @Test
    void alternateSeedsExposeKnownNflDisagreementInBothDirections() throws Exception {
        seed(1, fixtures.get("104"));
        var madden = row(picture("?season=1"), "DET");
        var nfl = row(picture("?season=1&rules=nfl"), "DET");
        assertThat(madden.get("seed").asInt()).isEqualTo(7);
        assertThat(madden.get("otherRulesSeed").asInt()).isEqualTo(6);
        assertThat(nfl.get("seed").asInt()).isEqualTo(6);
        assertThat(nfl.get("otherRulesSeed").asInt()).isEqualTo(7);
        assertThat(row(picture("?season=1"), "PHI").get("otherRulesSeed").isNull()).isTrue();
        assertThat(row(picture("?season=1&rules=nfl"), "WAS").get("otherRulesSeed").isNull()).isTrue();
    }

    @Test
    void loaderSeparatesCompletedAndRemainingRegularGamesWithWeekBoundsAndIdentities() throws Exception {
        var entities = seed(0, fixtures.get("103"));
        games.deleteAllInBatch();
        save(1, 0, 1, 0, 3, entities.get("BUF"), entities.get("NYG"), 21, 21);
        save(2, 0, 1, 17, 1, entities.get("BUF"), entities.get("NYG"), null, null);
        save(3, 0, 1, 18, 2, entities.get("BUF"), entities.get("NYG"), 99, 0);
        save(4, 0, 0, 0, 2, entities.get("BUF"), entities.get("NYG"), 99, 0);
        save(5, 0, 1, -1, 2, entities.get("BUF"), entities.get("NYG"), 99, 0);
        save(6, 1, 1, 0, 1, entities.get("BUF"), entities.get("NYG"), null, null);
        var state = loader.load(null);
        assertThat(state.season()).isZero();
        assertThat(state.teams()).hasSize(2);
        assertThat(state.completedGames()).containsExactly(new PlayoffSeeding.Game(0, "BUF", "NYG", 21, 21));
        assertThat(state.remainingGames()).containsExactly(new SeasonStateLoader.RemainingGame(2, 17, "BUF", "NYG",
                entities.get("BUF").getTeamId(), entities.get("NYG").getTeamId()));
        assertThat(state.throughWeek()).isZero();
        assertThat(state.nextWeek()).isEqualTo(17);
        var response = picture("");
        assertThat(response.get("gamesPlayed").asInt()).isEqualTo(1);
        assertThat(response.get("gamesRemaining").asInt()).isEqualTo(1);
        assertThat(row(response, "BUF").get("ties").asInt()).isEqualTo(1);
        assertThat(row(response, "BUF").get("reasons").isEmpty()).isTrue();
    }

    @Test
    void unplayedSeasonHasNullThroughWeekAndAllTeamsAtZeroWins() throws Exception {
        var entities = seed(0, fixtures.get("103"));
        games.deleteAllInBatch();
        save(1, 0, 1, 0, 0, entities.get("BUF"), entities.get("NYG"), null, null);
        var response = picture("?season=0");
        assertThat(response.get("throughWeek").isNull()).isTrue();
        assertThat(response.get("nextWeek").asInt()).isZero();
        assertThat(row(response, "BUF").get("wins").asInt()).isZero();
    }

    @Test
    void unresolvedNflTiesKeepBothConferencesAndFlagEveryAffectedTeam() throws Exception {
        var fixture = fixtures.get("103");
        var entities = seed(0, fixture);
        games.deleteAllInBatch();
        for (int i = 0; i < fixture.teams().size(); i += 2) {
            save(i + 1, 0, 1, 0, 0, entities.get(fixture.teams().get(i).abbr()),
                    entities.get(fixture.teams().get(i + 1).abbr()), null, null);
        }
        var nfl = picture("?season=0&rules=nfl");
        var madden = picture("?season=0");
        assertThat(nfl.get("conferences").size()).isEqualTo(2);
        for (var conference : nfl.get("conferences")) {
            assertThat(conference.get("seeds").size()).isEqualTo(7);
            assertThat(conference.get("hunt").size()).isEqualTo(9);
            var divisions = fixture.teams().stream().filter(t -> t.conference().equals(conference.get("name").asText()))
                    .collect(java.util.stream.Collectors.groupingBy(PlayoffSeeding.Team::division)).values().stream()
                    .map(division -> division.stream().map(PlayoffSeeding.Team::abbr).sorted().toList()).toList();
            var expected = new ArrayList<String>();
            for (int position = 0; position < 4; position++) {
                int divisionPosition = position;
                expected.addAll(divisions.stream().map(division -> division.get(divisionPosition)).sorted().toList());
            }
            var actual = new ArrayList<>(abbreviations(conference.get("seeds")));
            actual.addAll(abbreviations(conference.get("hunt")));
            assertThat(actual).containsExactlyElementsOf(expected);
            for (int i = 0; i < actual.size(); i++) {
                var team = actual.get(i);
                var nflRow = row(nfl, team);
                var maddenRow = row(madden, team);
                assertThat(nflRow.get("divisionWinner").asBoolean()).isEqualTo(i < 4);
                assertThat(nflRow.get("reasons").toString()).contains("alphabetical order shown is arbitrary", "coin toss");
                assertThat(nflRow.get("otherRulesSeed")).isEqualTo(maddenRow.has("seed")
                        ? maddenRow.get("seed") : com.fasterxml.jackson.databind.node.NullNode.getInstance());
                assertThat(maddenRow.get("otherRulesSeed")).isEqualTo(nflRow.has("seed")
                        ? nflRow.get("seed") : com.fasterxml.jackson.databind.node.NullNode.getInstance());
            }
        }
    }

    @Test
    void invalidRulesAndMissingSeasonsReturnContractStatuses() throws Exception {
        http.perform(get("/api/playoffs/picture?rules=unknown")).andExpect(status().isBadRequest());
        http.perform(get("/api/playoffs/picture?season=8")).andExpect(status().isNotFound());
        http.perform(get("/api/playoffs/picture")).andExpect(status().isNotFound());
    }

    @Test
    void missingConferenceOrDivisionRejectsWholePicture() throws Exception {
        var entities = seed(0, fixtures.get("103"));
        for (String field : List.of("conference", "division")) {
            var team = entities.get("BUF");
            team.setConference(field.equals("conference") ? null : "AFC");
            team.setDivision(field.equals("division") ? " " : "AFC East");
            teams.saveAndFlush(team);
            var response = http.perform(get("/api/playoffs/picture?season=0")).andExpect(status().isNotFound()).andReturn();
            assertThat(response.getResolvedException().getMessage()).contains("conference or division");
        }
    }

    @Test
    void pictureCacheKeepsResponseUntilSharedEviction() throws Exception {
        seed(0, fixtures.get("103"));
        odds.odds(0, "madden");
        var before = picture("?season=0");
        assertThat(caches.getCache("playoffPicture").getNativeCache()).isInstanceOf(com.github.benmanes.caffeine.cache.Cache.class);
        games.deleteAllInBatch();
        assertThat(picture("?season=0")).isEqualTo(before);
        new CacheNames().allStatsCaches(caches).resolveCaches(null).forEach(org.springframework.cache.Cache::clear);
        http.perform(get("/api/playoffs/picture?season=0")).andExpect(status().isNotFound());
    }

    @Test
    void pictureRowsCarryTheSameOddsAsTheBaselineForBothRules() throws Exception {
        seed(0, fixtures.get("103"));
        for (String rules : List.of("madden", "nfl")) {
            var body = json.readTree(http.perform(get("/api/playoffs/odds?season=0&rules=" + rules))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
            var picture = picture("?season=0&rules=" + rules);
            for (var conference : body.get("conferences")) for (var baseline : conference.get("teams")) {
                assertThat(row(picture, baseline.get("team").get("abbrName").asText()).get("odds"))
                        .isEqualTo(baseline.get("odds"));
            }
        }
    }

    @Test
    void pictureAddsOddsWhenBaselineBecomesAvailableAfterAnEarlierRequest() throws Exception {
        seed(0, fixtures.get("103"));
        assertThat(row(picture("?season=0"), "BUF").has("odds")).isFalse();
        odds.odds(null, "madden");
        assertThat(row(picture("?season=0"), "BUF").has("odds")).isTrue();
    }

    @Test
    void missingOrFailedOddsNeverBreakPictureAndAreOmitted() throws Exception {
        seed(0, fixtures.get("103"));
        for (boolean fail : List.of(false, true)) {
            var unavailable = new OddsService(loader, elo, new SimulationService(), 100, caches, new com.rzs.stats.playoffs.ComputeGate(2, 100), invalidation) {
                @Override public Response available(Integer season, String rules) {
                    if (fail) throw new IllegalStateException("Unavailable baseline");
                    return null;
                }
            };
            var service = new PlayoffPictureService(loader, unavailable, games);
            var endpoint = new PlayoffsController(service, unavailable, null);
            var response = MockMvcBuilders.standaloneSetup(endpoint).build().perform(get("/api/playoffs/picture?season=0"))
                    .andExpect(status().isOk()).andReturn();
            var body = json.readTree(response.getResponse().getContentAsString());
            for (var conference : body.get("conferences")) for (String group : List.of("seeds", "hunt")) {
                for (var row : conference.get(group)) assertThat(row.has("odds")).isFalse();
            }
        }
    }

    private void assertSeedMarks(JsonNode row, int position) {
        var marks = row.get("seeds");
        assertThat(marks.size()).isEqualTo(7);
        for (int i = 1; i <= 7; i++) {
            if (i == position) assertThat(marks.get(i - 1).isNull()).isTrue();
            else assertThat(marks.get(i - 1).asText()).isEqualTo(i < position ? "out" : "safe");
        }
    }

    @Test
    void clinchEndpointUsesRealSeasonAndSharedCaffeineEviction() throws Exception {
        seed(1, fixtures.get("104"));
        var response = http.perform(get("/api/playoffs/clinch?season=1")).andExpect(status().isOk())
                .andExpect(jsonPath("$.season").value(1)).andExpect(jsonPath("$.exhaustive").value(true))
                .andExpect(jsonPath("$.teams.length()").value(32)).andReturn().getResponse().getContentAsString();
        var rows = json.readTree(response).get("teams");
        for (var row : rows) {
            String abbr = row.get("team").get("abbrName").asText();
            int position = fixtures.get("104").maddenSeeds().values().stream().mapToInt(seeds -> seeds.indexOf(abbr) + 1)
                    .filter(i -> i > 0).findFirst().orElse(8);
            assertSeedMarks(row, position);
            boolean in = position <= 7;
            assertThat(row.get("playoffs").asText()).isEqualTo(in ? "clinched" : "eliminated");
        }
        http.perform(get("/api/playoffs/clinch?rules=nfl&season=1")).andExpect(status().isOk())
                .andExpect(jsonPath("$.exhaustive").value(false));
        http.perform(get("/api/playoffs/clinch?rules=unknown")).andExpect(status().isBadRequest());
        http.perform(get("/api/playoffs/clinch?season=99")).andExpect(status().isNotFound());
        assertThat(caches.getCache("playoffClinch").getNativeCache()).isInstanceOf(com.github.benmanes.caffeine.cache.Cache.class);
        games.deleteAllInBatch();
        http.perform(get("/api/playoffs/clinch?season=1")).andExpect(status().isOk()).andExpect(content().json(response));
        new CacheNames().allStatsCaches(caches).resolveCaches(null).forEach(org.springframework.cache.Cache::clear);
        http.perform(get("/api/playoffs/clinch?season=1")).andExpect(status().isNotFound());
    }

    private JsonNode picture(String query) throws Exception {
        return json.readTree(http.perform(get("/api/playoffs/picture" + query)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private List<String> abbreviations(JsonNode rows) {
        var result = new ArrayList<String>();
        rows.forEach(row -> result.add(row.get("team").get("abbrName").asText()));
        return result;
    }

    private JsonNode row(JsonNode picture, String abbr) {
        for (var conference : picture.get("conferences")) {
            for (String group : List.of("seeds", "hunt")) {
                for (var row : conference.get(group)) {
                    if (row.get("team").get("abbrName").asText().equals(abbr)) return row;
                }
            }
        }
        throw new AssertionError("Missing " + abbr);
    }

    private Map<String, TeamEntity> seed(int season, Fixture fixture) {
        var entities = new HashMap<String, TeamEntity>();
        teams.findAll().forEach(t -> entities.put(t.getAbbrName(), t));
        for (var source : fixture.teams()) {
            if (entities.containsKey(source.abbr())) continue;
            var team = new TeamEntity();
            team.setTeamId(entities.size() + 1);
            team.setAbbrName(source.abbr());
            team.setDisplayName(source.abbr() + " display");
            team.setConference(source.conference());
            team.setDivision(source.division());
            entities.put(source.abbr(), teams.save(team));
        }
        int id = 0;
        for (var game : fixture.games()) save(++id, season, 1, game.week(), 2, entities.get(game.home()), entities.get(game.away()), game.homeScore(), game.awayScore());
        games.flush();
        return entities;
    }

    private void save(int id, int season, int stage, int week, int status, TeamEntity home, TeamEntity away, Integer hs, Integer as) {
        var game = new GameEntity();
        game.setGameId(id);
        game.setSeasonIndex(season);
        game.setStageIndex(stage);
        game.setWeekIndex(week);
        game.setStatus(status);
        game.setHomeTeam(home);
        game.setAwayTeam(away);
        game.setHomeScore(hs);
        game.setAwayScore(as);
        games.saveAndFlush(game);
    }
}
