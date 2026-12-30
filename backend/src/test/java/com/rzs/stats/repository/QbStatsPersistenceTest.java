package com.rzs.stats.repository;

import com.rzs.stats.model.entity.QbGameStatEntity;
import com.rzs.stats.model.entity.TeamEntity;
import com.rzs.stats.model.entity.GameEntity;
import com.rzs.stats.model.entity.TeamGameStatEntity;
import com.rzs.stats.client.NeonSportzClient;
import com.rzs.stats.service.QbStatsSyncService;
import com.rzs.stats.service.SyncService;
import com.rzs.stats.service.TeamEfficiencyCalculator;
import com.rzs.stats.service.TeamEfficiencyService;
import com.sun.net.httpserver.HttpServer;
import jakarta.persistence.EntityManager;
import org.springframework.test.util.ReflectionTestUtils;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import com.rzs.stats.service.QbStatsWeekWriter;
import com.rzs.stats.service.QbStatsService;
import com.rzs.stats.service.QbStatsCalculator;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.annotation.Import;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest
@Import({QbStatsWeekWriter.class, QbStatsService.class, QbStatsCalculator.class,
        TeamEfficiencyService.class, TeamEfficiencyCalculator.class})
class QbStatsPersistenceTest {
    @Autowired QbGameStatRepository repository;
    @Autowired TeamRepository teams;
    @Autowired QbStatsWeekWriter writer;
    @Autowired QbStatsService stats;
    @Autowired TeamEfficiencyService efficiency;
    @Autowired GameRepository games;
    @Autowired TeamGameStatRepository teamStats;
    @Autowired EntityManager entityManager;

    private QbGameStatEntity row(int week, int yards) {
        TeamEntity team = teams.findByTeamId(1).orElseGet(() -> {
            var t = new TeamEntity();
            t.setTeamId(1);
            t.setAbbrName("AAA");
            return teams.save(t);
        });
        var row = new QbGameStatEntity();
        row.setRosterId("123");
        row.setPlayerName("Quarterback");
        row.setTeam(team);
        row.setSeasonIndex(0);
        row.setStageIndex(1);
        row.setWeekIndex(week);
        row.setPassYds(yards);
        return row;
    }

    @Test
    void weeklyRanksHaveNoMovementWhileSeasonRanksRetainMovement() {
        var a0 = row(0, 400);
        var b0 = row(0, 200);
        var a1 = row(1, 0);
        var b1 = row(1, 600);
        a0.setRosterId("a");
        a1.setRosterId("a");
        b0.setRosterId("b");
        b1.setRosterId("b");
        for (var stat : List.of(a0, b0, a1, b1)) stat.setPassAtt(20);
        repository.saveAllAndFlush(List.of(a0, b0, a1, b1));

        var weekly = stats.leaderboard(QbStatsService.Scope.WEEK, 0, 1, QbStatsService.Stage.REGULAR, null, true);
        assertThat(weekly).extracting(d -> d.rosterId).containsExactly("b", "a");
        assertThat(weekly).extracting(d -> d.rank).containsExactly(1, 2);
        assertThat(weekly).allSatisfy(d -> assertThat(d.rankChange).isNull());
        var season = stats.leaderboard(QbStatsService.Scope.SEASON, 0, 1, QbStatsService.Stage.REGULAR, null, false);
        assertThat(season).extracting(d -> d.rosterId).containsExactly("b", "a");
        assertThat(season).extracting(d -> d.rankChange).containsExactly(1, -1);
    }

    @Test
    void replacingWeekUpdatesUniquePlayerGameAndPreservesOtherWeeks() {
        writer.replaceWeek(0, 1, 0, List.of(row(0, 100)), List.of());
        writer.replaceWeek(0, 1, 1, List.of(row(1, 200)), List.of());
        writer.replaceWeek(0, 1, 0, List.of(row(0, 300)), List.of());
        repository.flush();
        assertThat(repository.findInScope(0, 0, 17)).extracting(QbGameStatEntity::getPassYds).containsExactly(300, 200);
        assertThat(repository.existsBySeasonIndexAndStageIndexAndWeekIndex(0, 1, 0)).isTrue();
    }

    @Test
    void backfillFillsOnlyMissingCatchesAndPreservesQuarterbackRowsAndOtherTeamStats() {
        var qb = row(0, 300);
        var home = teamRow(qb.getTeam(), 0);
        home.setPassAtt(28);
        home.setRushAtt(16);
        home.setTotalYds(390);
        home.setPlayerLinesMissing(null);
        var awayTeam = new TeamEntity();
        awayTeam.setTeamId(2);
        awayTeam.setAbbrName("BBB");
        var away = teamRow(teams.save(awayTeam), 0);
        away.setPunts(4);
        away.setCatchesAllowed(7);
        writer.replaceWeek(0, 1, 0, List.of(qb), List.of(home, away));
        entityManager.flush();
        entityManager.clear();

        assertThat(writer.backfillCatchesAllowed(0, 0, Map.of("BBB", 12))).isFalse();
        assertThat(writer.backfillCatchesAllowed(0, 0, Map.of("AAA", 16, "BBB", 12))).isTrue();
        entityManager.flush();
        entityManager.clear();

        assertThat(repository.findInScope(0, 0, 0)).singleElement()
                .usingRecursiveComparison().ignoringFields("team").isEqualTo(qb);
        var stored = teamStats.findInScope(0, 0, 0);
        assertThat(stored).usingRecursiveComparison().ignoringFields("team", "catchesAllowed").isEqualTo(List.of(home, away));
        assertThat(stored).extracting(TeamGameStatEntity::getCatchesAllowed).containsExactly(16, 7);
        assertThat(writer.backfillCatchesAllowed(0, 0, Map.of("AAA", 5))).isFalse();
    }

    @Test
    void replacingAWeekDetectsCatchCountChangesAndKeepsThemWhenTheFeedIsEmpty() {
        var qb = row(0, 100);
        var original = teamRow(qb.getTeam(), 0);
        original.setCatchesAllowed(7);
        writer.replaceWeek(0, 1, 0, List.of(qb), List.of(original));

        var refreshed = teamRow(qb.getTeam(), 0);
        refreshed.setCatchesAllowed(16);
        assertThat(writer.replaceWeek(0, 1, 0, List.of(row(0, 100)), List.of(refreshed))).isTrue();

        assertThat(writer.replaceWeek(0, 1, 0, List.of(row(0, 100)), List.of(teamRow(qb.getTeam(), 0)))).isFalse();
        var withoutDefense = teamRow(qb.getTeam(), 0);
        assertThat(writer.replaceWeek(0, 1, 0, List.of(row(0, 200)), List.of(withoutDefense))).isTrue();
        entityManager.flush();
        entityManager.clear();
        assertThat(teamStats.findInScope(0, 0, 0)).extracting(TeamGameStatEntity::getCatchesAllowed).containsExactly(16);
        assertThat(repository.findInScope(0, 0, 0)).extracting(QbGameStatEntity::getPassYds).containsExactly(200);
    }

    @Test
    void offenseAndOpponentDefenseUseTheRedZoneRuleForEachGame() {
        var a = row(0, 100).getTeam();
        var b = new TeamEntity();
        b.setTeamId(2);
        b.setAbbrName("BBB");
        b.setDisplayName("Team B");
        teams.save(b);
        a.setDisplayName("Team A");
        var simmedA = teamRow(a, 0);
        simmedA.setCatchesAllowed(7);
        simmedA.setPassTds(2);
        simmedA.setRedZones(2);
        simmedA.setRedZoneTds(1);
        var simmedB = teamRow(b, 0);
        simmedB.setCatchesAllowed(16);
        simmedB.setPassTds(2);
        simmedB.setRedZones(3);
        simmedB.setRedZoneTds(1);
        var playedA = teamRow(a, 1);
        playedA.setPassTds(2);
        playedA.setRedZones(2);
        playedA.setRedZoneTds(1);
        var playedB = teamRow(b, 1);
        playedB.setPassTds(1);
        playedB.setRedZones(1);
        teamStats.saveAll(List.of(simmedA, simmedB, playedA, playedB));
        for (int week : List.of(0, 1)) {
            var game = new GameEntity();
            game.setGameId(week);
            game.setSeasonIndex(0);
            game.setStageIndex(1);
            game.setWeekIndex(week);
            game.setStatus(2);
            game.setHomeTeam(a);
            game.setAwayTeam(b);
            games.save(game);
        }
        entityManager.flush();
        entityManager.clear();

        assertThat(efficiency.efficiency(0, QbStatsService.Stage.REGULAR)).hasSize(2).allSatisfy(t -> {
            assertThat(t.games()).isEqualTo(2);
            assertThat(t.offense().redZoneTdRate()).isEqualTo(t.teamId() == 1 ? 2.0 / 3 : 1.0 / 3);
            assertThat(t.defense().redZoneTdRate()).isEqualTo(t.teamId() == 1 ? 1.0 / 3 : 2.0 / 3);
        });
    }

    @Test
    void incrementalSyncBackfillsOnlyDefenseAfterCurrentWeeksAndRetriesEmptyFeedsAndFailures() throws Exception {
        var team = row(3, 300).getTeam();
        for (int week : List.of(3, 4)) {
            var older = row(week, 300);
            older.setSeasonIndex(1);
            var oldTeam = teamRow(team, week);
            oldTeam.setSeasonIndex(1);
            writer.replaceWeek(1, 1, week, List.of(older), List.of(oldTeam));
        }
        for (int id : List.of(3, 4, 5)) {
            var game = new GameEntity();
            game.setGameId(id);
            game.setSeasonIndex(id == 5 ? 2 : 1);
            game.setStageIndex(1);
            game.setWeekIndex(Math.min(id, 4));
            game.setStatus(2);
            game.setHomeTeam(team);
            games.save(game);
        }
        games.flush();
        var requests = new CopyOnWriteArrayList<String>();
        var fail = new AtomicBoolean(true);
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/leagues/TEST/stats/", exchange -> {
            int season = exchange.getRequestURI().getQuery().contains("seasonIndex=1") ? 1 : 2;
            int week = exchange.getRequestURI().getQuery().contains("weekIndex=3") ? 3 : 4;
            String path = exchange.getRequestURI().getPath();
            String kind = path.split("/")[4];
            requests.add(season + "/" + week + "/" + kind);
            if (season == 1 && week == 4 && kind.equals("defense") && fail.get()) {
                exchange.sendResponseHeaders(500, -1);
                exchange.close();
                return;
            }
            String response = switch (path) {
                case "/leagues/TEST/stats/passing/" -> """
                        {"results":[{"player__rosterId":"new-id","player__fullName":"Quarterback",
                        "player__position":"QB","team__abbrName":"AAA","passTotalYds":200}],"next":null}
                        """;
                case "/leagues/TEST/stats/teams/" -> """
                        {"results":[{"team__abbrName":"AAA","offTotalPassYds":200}],"next":null}
                        """;
                case "/leagues/TEST/stats/defense/" -> week == 3 ? "{\"results\":[],\"next\":null}" : """
                        {"results":[{"team__abbrName":"AAA","defTotalCatchAllowed":16}],"next":null}
                        """;
                default -> "{\"results\":[],\"next\":null}";
            };
            byte[] body = response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (var output = exchange.getResponseBody()) { output.write(body); }
        });
        server.start();
        try {
            var client = new NeonSportzClient();
            ReflectionTestUtils.setField(client, "baseUrl", "http://127.0.0.1:" + server.getAddress().getPort());
            ReflectionTestUtils.setField(client, "league", "TEST");
            var sync = new QbStatsSyncService(client, games, teams, repository, teamStats, writer);
            assertThat(sync.syncIncremental(2, java.util.Set.of())).isEqualTo(1);
            assertThat(sync.getStatus().success()).isTrue();
            assertThat(requests).containsExactly("2/4/passing", "2/4/rushing", "2/4/teams", "2/4/kicking",
                    "2/4/punting", "2/4/defense", "1/3/defense", "1/4/defense");
            assertThat(repository.findInScope(2, 4, 4)).extracting(QbGameStatEntity::getRosterId).containsExactly("new-id");

            fail.set(false);
            requests.clear();
            assertThat(sync.syncIncremental(2, java.util.Set.of())).isEqualTo(1);
            assertThat(sync.getStatus().success()).isTrue();
            assertThat(sync.committedChanges()).isEqualTo(2);
            assertThat(requests).containsExactly("1/3/defense", "1/4/defense");
            assertThat(repository.findInScope(1, 4, 4)).extracting(QbGameStatEntity::getRosterId).containsExactly("123");
            assertThat(teamStats.findInScope(1, 3, 4)).extracting(TeamGameStatEntity::getCatchesAllowed)
                    .containsExactly(null, 16);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void incrementalSyncCompletesPartialWeeksAndKeepsStoredCatchesWhenDefenseIsLaterEmpty() throws Exception {
        var qb = row(0, 100);
        var home = qb.getTeam();
        var away = new TeamEntity();
        away.setTeamId(2);
        away.setAbbrName("BBB");
        teams.saveAndFlush(away);
        for (int week = 0; week <= 2; week++) {
            var game = new GameEntity();
            game.setGameId(week);
            game.setSeasonIndex(0);
            game.setStageIndex(1);
            game.setWeekIndex(week);
            game.setStatus(2);
            game.setHomeTeam(home);
            game.setAwayTeam(away);
            games.save(game);
        }
        games.flush();
        writer.replaceWeek(0, 1, 0, List.of(qb), List.of(teamRow(home, 0)));
        var storedHome = teamRow(home, 1);
        var storedAway = teamRow(away, 1);
        storedHome.setCatchesAllowed(0);
        storedAway.setCatchesAllowed(0);
        writer.replaceWeek(0, 1, 1, List.of(row(1, 200)), List.of(storedHome, storedAway));
        teamStats.flush();
        assertThat(teamStats.countBySeasonIndexAndStageIndexAndWeekIndex(0, 1, 0)).isEqualTo(1);
        var requests = new CopyOnWriteArrayList<String>();
        var defenderCatches = new AtomicInteger(16);
        var passYards = new AtomicInteger(300);
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/leagues/TEST/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            requests.add(exchange.getRequestURI().toString());
            String response = switch (path) {
                case "/leagues/TEST/" -> "{\"season\":0}";
                case "/leagues/TEST/stats/passing/" -> """
                        {"results":[{"player__rosterId":"123","player__fullName":"Quarterback",
                        "player__position":"QB","team__abbrName":"AAA","passTotalYds":%d}],"next":null}
                        """.formatted(passYards.get());
                case "/leagues/TEST/stats/teams/" -> """
                        {"results":[{"team__abbrName":"AAA","offTotalPassYds":300},
                        {"team__abbrName":"BBB"}],"next":null}
                        """;
                case "/leagues/TEST/stats/defense/" -> defenderCatches.get() == 0 ? "{\"results\":[],\"next\":null}" : """
                        {"results":[{"team__abbrName":"AAA","defTotalCatchAllowed":%d},{"team__abbrName":"BBB","defTotalCatchAllowed":0}],"next":null}
                        """.formatted(defenderCatches.get());
                default -> "{\"results\":[],\"next\":null}";
            };
            byte[] body = response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (var output = exchange.getResponseBody()) {
                output.write(body);
            }
        });
        server.start();
        try {
            var client = new NeonSportzClient();
            ReflectionTestUtils.setField(client, "baseUrl", "http://127.0.0.1:" + server.getAddress().getPort());
            ReflectionTestUtils.setField(client, "league", "TEST");
            var sync = new QbStatsSyncService(client, games, teams, repository, teamStats, writer);
            sync.syncIncremental(0, java.util.Set.of());
            assertThat(sync.getStatus().success()).isTrue();
            assertThat(sync.getStatus().message()).isEqualTo("2 QB weeks synced");
            assertThat(teamStats.countBySeasonIndexAndStageIndexAndWeekIndex(0, 1, 0)).isEqualTo(2);
            assertThat(repository.findInScope(0, 0, 0)).extracting(QbGameStatEntity::getPassYds).containsExactly(300);
            assertThat(requests).anyMatch(r -> r.contains("weekIndex=0"));
            assertThat(requests).noneMatch(r -> r.contains("weekIndex=1"));
            requests.clear();
            sync.syncIncremental(0, java.util.Set.of());
            assertThat(sync.getStatus().success()).isTrue();
            assertThat(sync.getStatus().message()).isEqualTo("0 QB weeks synced");
            assertThat(requests).noneMatch(r -> r.contains("weekIndex=0") || r.contains("weekIndex=1"));
            assertThat(requests).isEmpty();

            defenderCatches.set(22);
            var changedWeek = Set.of(new SyncService.Week(0, 0));
            assertThat(sync.syncIncremental(0, changedWeek)).isEqualTo(1);
            assertThat(teamStats.findInScope(0, 0, 0)).extracting(TeamGameStatEntity::getCatchesAllowed).containsExactly(22, 0);

            defenderCatches.set(0);
            passYards.set(350);
            assertThat(sync.syncIncremental(0, changedWeek)).isEqualTo(1);
            assertThat(repository.findInScope(0, 0, 0)).extracting(QbGameStatEntity::getPassYds).containsExactly(350);
            assertThat(teamStats.findInScope(0, 0, 0)).extracting(TeamGameStatEntity::getCatchesAllowed).containsExactly(22, 0);
        } finally {
            server.stop(0);
        }
    }

    private TeamGameStatEntity teamRow(TeamEntity team, int week) {
        var row = new TeamGameStatEntity();
        row.setTeam(team);
        row.setSeasonIndex(0);
        row.setStageIndex(1);
        row.setWeekIndex(week);
        row.setPlayerLinesMissing(false);
        return row;
    }

    @Test
    void scopeQueriesSeparatePlayoffsAndExcludePreseason() {
        var preseason = row(0, 50);
        preseason.setStageIndex(0);
        repository.saveAll(List.of(preseason, row(17, 100), row(18, 200), row(22, 300)));
        repository.flush();
        assertThat(repository.findInScope(null, 0, 17)).extracting(QbGameStatEntity::getPassYds).containsExactly(100);
        assertThat(repository.findInScope(null, 18, 22)).extracting(QbGameStatEntity::getPassYds).containsExactly(200, 300);
    }
}
