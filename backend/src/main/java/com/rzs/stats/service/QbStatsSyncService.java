package com.rzs.stats.service;

import com.rzs.stats.client.NeonSportzClient;
import com.rzs.stats.model.entity.QbGameStatEntity;
import com.rzs.stats.model.entity.GameEntity;
import com.rzs.stats.model.entity.TeamEntity;
import com.rzs.stats.model.entity.TeamGameStatEntity;
import com.rzs.stats.model.ns.NsDefenseStat;
import com.rzs.stats.model.ns.NsKickingStat;
import com.rzs.stats.model.ns.NsPuntingStat;
import com.rzs.stats.model.ns.NsPassingStat;
import com.rzs.stats.model.ns.NsRushingStat;
import com.rzs.stats.model.ns.NsTeamStat;
import com.rzs.stats.repository.GameRepository;
import com.rzs.stats.repository.QbGameStatRepository;
import com.rzs.stats.repository.TeamGameStatRepository;
import com.rzs.stats.repository.TeamRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import java.util.function.Function;
import java.util.function.ToIntFunction;

@Service
public class QbStatsSyncService {
    private static final Logger log = LoggerFactory.getLogger(QbStatsSyncService.class);
    private final NeonSportzClient client;
    private final GameRepository games;
    private final TeamRepository teams;
    private final QbGameStatRepository repository;
    private final TeamGameStatRepository teamRepository;
    private final QbStatsWeekWriter writer;
    private volatile Status status = new Status(false, null, null, null);

    public QbStatsSyncService(NeonSportzClient client, GameRepository games, TeamRepository teams,
                              QbGameStatRepository repository, TeamGameStatRepository teamRepository, QbStatsWeekWriter writer) {
        this.client = client;
        this.games = games;
        this.teams = teams;
        this.repository = repository;
        this.teamRepository = teamRepository;
        this.writer = writer;
    }

    public record Status(boolean inProgress, String message, Instant completedAt, Boolean success) {}
    public Status getStatus() { return status; }
    public int syncIncremental(int current, Set<SyncService.Week> changedWeeks) {
        return sync(false, null, current, changedWeeks);
    }
    public void syncAll() { syncAll(null); }
    public void syncAll(Integer season) { sync(true, season, client.fetchLeagueInfo().getSeason(), Set.of()); }

    private synchronized void begin(Integer season) {
        if (status.inProgress()) throw new IllegalStateException("QB sync is already running");
        status = new Status(true, "QB sync started" + (season == null ? "" : " for season " + season), null, null);
    }

    private volatile long committedChanges;
    public long committedChanges() { return committedChanges; }

    private final Set<SyncService.Week> pending = new HashSet<>();

    private int sync(boolean full, Integer requestedSeason, int current, Set<SyncService.Week> changedWeeks) {
        begin(requestedSeason);
        int weeksSynced = 0;
        int changed = 0;
        String failure = "QB sync interrupted";
        boolean success = false;
        try {
            pending.addAll(changedWeeks);
            Map<String, TeamEntity> byAbbr = teams.findAll().stream().collect(Collectors.toMap(TeamEntity::getAbbrName, t -> t));
            List<SyncService.Week> defenseBackfill = new ArrayList<>();
            for (int season = requestedSeason == null ? 0 : requestedSeason;
                 season <= (requestedSeason == null ? current : requestedSeason); season++) {
                List<GameEntity> completed = games.findCompletedInScope(season, 0, 22);
                final int seasonIndex = season;
                List<Integer> weeks = java.util.stream.Stream.concat(completed.stream().map(GameEntity::getWeekIndex),
                        pending.stream().filter(w -> w.season() == seasonIndex).map(SyncService.Week::week)).distinct().sorted().toList();
                for (int week : weeks) {
                    Set<String> completedTeams = new HashSet<>();
                    completed.stream().filter(g -> g.getWeekIndex() == week).forEach(g -> {
                        if (g.getHomeTeam() != null) completedTeams.add(g.getHomeTeam().getAbbrName());
                        if (g.getAwayTeam() != null) completedTeams.add(g.getAwayTeam().getAbbrName());
                    });
                    var key = new SyncService.Week(season, week);
                    if (!full && !pending.contains(key)
                            && repository.existsBySeasonIndexAndStageIndexAndWeekIndex(season, 1, week)
                            && teamRepository.countBySeasonIndexAndStageIndexAndWeekIndex(season, 1, week) >= completedTeams.size()) {
                        if (teamRepository.existsBySeasonIndexAndStageIndexAndWeekIndexAndCatchesAllowedIsNull(season, 1, week))
                            defenseBackfill.add(key);
                        continue;
                    }
                    pending.add(key);
                    if (syncWeek(key, byAbbr, completedTeams)) { changed++; committedChanges++; }
                    pending.remove(key);
                    weeksSynced++;
                }
            }
            try {
                for (var key : defenseBackfill) {
                    status = new Status(true, "Backfilling catches allowed for season " + key.season()
                            + ", week " + key.week(), null, null);
                    var defense = client.fetchDefenseStats(key.season(), 1, key.week());
                    if (writer.backfillCatchesAllowed(key.season(), key.week(), catchesAllowedByTeam(defense))) {
                        changed++;
                        committedChanges++;
                    }
                    weeksSynced++;
                }
            } catch (RuntimeException e) {
                log.warn("Catches-allowed backfill stopped; the next sync retries it", e);
            }
            success = true;
        } catch (Exception e) {
            failure = e.getMessage();
            log.error("QB sync failed", e);
        } catch (Error e) {
            failure = e.getMessage();
            throw e;
        } finally {
            status = new Status(false, success ? weeksSynced + " QB weeks synced" + (requestedSeason == null ? "" : " for season " + requestedSeason) : "QB sync failed: " + failure, Instant.now(), success);
        }
        return changed;
    }

    private boolean syncWeek(SyncService.Week key, Map<String, TeamEntity> teams, Set<String> completedTeams) {
        int season = key.season(), week = key.week();
        status = new Status(true, "Syncing QB season " + season + ", week " + week, null, null);
        var passing = client.fetchPassingStats(season, 1, week);
        var rushing = client.fetchRushingStats(season, 1, week);
        var teamStats = client.fetchTeamsStats(season, 1, week);
        var kicking = client.fetchKickingStats(season, 1, week);
        var punting = client.fetchPuntingStats(season, 1, week);
        var defense = client.fetchDefenseStats(season, 1, week);
        var teamRows = buildTeamRows(season, week, passing, rushing, teamStats, kicking, punting, defense, teams, completedTeams);
        return writer.replaceWeek(season, 1, week, buildRows(season, week, passing, rushing, teamStats, teams, completedTeams), teamRows);
    }

    private Map<String, Integer> catchesAllowedByTeam(List<NsDefenseStat> defense) {
        Map<String, Integer> totals = new HashMap<>();
        defense.forEach(d -> totals.merge(d.team__abbrName, d.defTotalCatchAllowed, Integer::sum));
        return totals;
    }

    List<QbGameStatEntity> buildRows(int season, int week, List<NsPassingStat> passing, List<NsRushingStat> rushing,
                                    List<NsTeamStat> teamStats, Map<String, TeamEntity> teams, Set<String> completedTeams) {
        var deduped = dedupeWeeklyStats(passing, rushing, teamStats);
        passing = deduped.passing();
        rushing = deduped.rushing();
        Map<String, Integer> passerYards = new HashMap<>();
        Map<String, Integer> fumbles = new HashMap<>();
        Map<String, NsTeamStat> contexts = teamStats.stream().collect(Collectors.toMap(t -> t.team__abbrName, t -> t));
        passing.forEach(p -> passerYards.merge(p.team__abbrName, p.passTotalYds, Integer::sum));
        rushing.forEach(r -> fumbles.merge(r.team__abbrName, r.rushTotalFum, Integer::sum));
        Map<String, QbGameStatEntity> rows = new LinkedHashMap<>();
        for (NsPassingStat p : passing) if ("QB".equals(p.player__position) && completedTeams.contains(p.team__abbrName)) {
            QbGameStatEntity row = rows.computeIfAbsent(p.player__rosterId,
                    id -> newRow(id, p.player__fullName, p.team__abbrName, teams, season, week));
            row.setPassAtt(p.passTotalAtt);
            row.setPassComp(p.passTotalComp);
            row.setPassYds(p.passTotalYds);
            row.setPassTd(p.passTotalTDs);
            row.setPassInt(p.passTotalInts);
            row.setPassSacks(p.passTotalSacks);
            if (p.passerAvgRating != null && !p.passerAvgRating.isBlank()) row.setPasserRating(Double.valueOf(p.passerAvgRating));
        }
        for (NsRushingStat r : rushing) if ("QB".equals(r.player__position) && completedTeams.contains(r.team__abbrName)) {
            QbGameStatEntity row = rows.computeIfAbsent(r.player__rosterId,
                    id -> newRow(id, r.player__fullName, r.team__abbrName, teams, season, week));
            row.setRushAtt(r.rushTotalAtt);
            row.setRushYds(r.rushTotalYds);
            row.setRushTd(r.rushTotalTDs);
            row.setRushFum(r.rushTotalFum);
        }
        for (QbGameStatEntity row : rows.values()) {
            String abbr = row.getTeam().getAbbrName();
            NsTeamStat context = Objects.requireNonNull(contexts.get(abbr), "Missing team stats for " + abbr);
            row.setTeamPasserYards(passerYards.getOrDefault(abbr, 0));
            row.setTeamNetPassYds(context.offTotalPassYds);
            row.setTeamSacks(context.offTotalSacks);
            row.setTeamFumbles(fumbles.getOrDefault(abbr, 0));
            row.setTeamFumblesLost(context.offTotalFumLost);
        }
        return new ArrayList<>(rows.values());
    }

    List<TeamGameStatEntity> buildTeamRows(int season, int week, List<NsPassingStat> passing, List<NsRushingStat> rushing,
                                           List<NsTeamStat> teamStats, List<NsKickingStat> kicking, List<NsPuntingStat> punting,
                                           List<NsDefenseStat> defense, Map<String, TeamEntity> teams, Set<String> completedTeams) {
        var deduped = dedupeWeeklyStats(passing, rushing, teamStats);
        passing = deduped.passing();
        rushing = deduped.rushing();
        Map<String, Integer> passAtt = new HashMap<>();
        Map<String, Integer> rushAtt = new HashMap<>();
        Map<String, Integer> punts = new HashMap<>();
        Map<String, int[]> kicks = new HashMap<>();
        Map<String, Integer> passYds = new HashMap<>();
        Map<String, Integer> rushYds = new HashMap<>();
        Map<String, Integer> catchesAllowed = catchesAllowedByTeam(defense);
        passing.forEach(p -> {
            passAtt.merge(p.team__abbrName, p.passTotalAtt, Integer::sum);
            passYds.merge(p.team__abbrName, p.passTotalYds, Integer::sum);
        });
        rushing.forEach(r -> {
            rushAtt.merge(r.team__abbrName, r.rushTotalAtt, Integer::sum);
            rushYds.merge(r.team__abbrName, r.rushTotalYds, Integer::sum);
        });
        punting.forEach(p -> punts.merge(p.team__abbrName, p.puntTotalAtt, Integer::sum));
        for (NsKickingStat k : kicking) {
            int[] sums = kicks.computeIfAbsent(k.team__abbrName, a -> new int[4]);
            sums[0] += k.fGTotalAtt;
            sums[1] += k.fGTotalMade;
            sums[2] += k.xPTotalAtt;
            sums[3] += k.xPTotalMade;
        }
        List<TeamGameStatEntity> rows = new ArrayList<>();
        for (NsTeamStat t : teamStats) {
            String abbr = t.team__abbrName;
            if (!completedTeams.contains(abbr)) continue;
            TeamGameStatEntity row = new TeamGameStatEntity();
            row.setTeam(Objects.requireNonNull(teams.get(abbr), "Unknown team " + abbr));
            row.setSeasonIndex(season);
            row.setStageIndex(1);
            row.setWeekIndex(week);
            row.setPassAtt(passAtt.getOrDefault(abbr, 0));
            row.setRushAtt(rushAtt.getOrDefault(abbr, 0));
            row.setPunts(punts.getOrDefault(abbr, 0));
            // Every team has defenders in every game, so no lines means they are not posted yet; null retries next sync.
            row.setCatchesAllowed(catchesAllowed.get(abbr));
            int[] k = kicks.getOrDefault(abbr, new int[4]);
            row.setFgAtt(k[0]);
            row.setFgMade(k[1]);
            row.setXpAtt(k[2]);
            row.setXpMade(k[3]);
            row.setSacks(t.offTotalSacks);
            row.setTotalYds(t.offTotalTotalYds);
            row.setFirstDowns(t.offTotal1stDowns);
            row.setThirdAtt(t.offTotal3rdDownAtt);
            row.setThirdConv(t.offTotal3rdDownConv);
            row.setFourthAtt(t.offTotal4thDownAtt);
            row.setFourthConv(t.offTotal4thDownConv);
            row.setRedZones(t.offTotalRedZones);
            row.setRedZoneTds(t.offTotalRedZoneTDs);
            row.setPassTds(t.offTotalPassTDs);
            row.setRushTds(t.offTotalRushTDs);
            row.setIntsLost(t.offTotalIntsLost);
            row.setFumLost(t.offTotalFumLost);
            row.setTwoPtAtt(t.offTotal2PtAtt);
            row.setTwoPtConv(t.offTotal2PtConv);
            boolean noKicker = !kicks.containsKey(abbr) && t.offTotalPassTDs + t.offTotalRushTDs > 0 && t.offTotal2PtAtt == 0;
            row.setPlayerLinesMissing(noKicker || fallsShort(passYds.getOrDefault(abbr, 0), t.offTotalPassYds)
                    || fallsShort(rushYds.getOrDefault(abbr, 0), t.offTotalRushYds));
            rows.add(row);
        }
        return rows;
    }

    // Player lines that cover under three quarters of the team's yards mean at least one player is absent.
    private boolean fallsShort(int playerYards, Integer teamYards) {
        return teamYards != null && teamYards > 20 && playerYards < 0.75 * teamYards;
    }

    record WeeklyStats(List<NsPassingStat> passing, List<NsRushingStat> rushing) {}

    WeeklyStats dedupeWeeklyStats(List<NsPassingStat> passing, List<NsRushingStat> rushing, List<NsTeamStat> teamStats) {
        Map<String, NsTeamStat> contexts = teamStats.stream().collect(Collectors.toMap(t -> t.team__abbrName, t -> t));
        passing = dedupeByPlayer(passing, p -> p.player__rosterId, p -> p.team__abbrName, p -> p.passTotalYds,
                abbr -> contexts.containsKey(abbr) ? contexts.get(abbr).offTotalPassYds : null, Map.of());
        for (int iteration = 0; iteration < 10; iteration++) {
            Map<String, Integer> sacks = new HashMap<>();
            Map<String, Integer> yards = new HashMap<>();
            passing.forEach(p -> {
                sacks.merge(p.team__abbrName, p.passTotalSacks, Integer::sum);
                yards.merge(p.team__abbrName, p.passTotalYds, Integer::sum);
            });
            int bestIndex = -1;
            String bestTeam = null;
            long bestGap = Long.MAX_VALUE;
            boolean tied = false;
            for (int i = 0; i < passing.size(); i++) {
                NsPassingStat p = passing.get(i);
                NsTeamStat source = contexts.get(p.team__abbrName);
                if (p.passTotalSacks <= 0 || source == null
                        || sacks.get(p.team__abbrName) <= source.offTotalSacks
                        || sacks.get(p.team__abbrName) - p.passTotalSacks != source.offTotalSacks) continue;
                long gapA = (long) yards.get(p.team__abbrName) - p.passTotalYds - source.offTotalPassYds;
                if (gapA < 0) continue;
                for (NsTeamStat target : teamStats) {
                    int targetSacks = sacks.getOrDefault(target.team__abbrName, 0);
                    if (targetSacks >= target.offTotalSacks || targetSacks + p.passTotalSacks != target.offTotalSacks) continue;
                    long gapB = (long) yards.getOrDefault(target.team__abbrName, 0) + p.passTotalYds - target.offTotalPassYds;
                    if (gapB < 0) continue;
                    long gap = gapA + gapB;
                    if (gap < bestGap) {
                        bestIndex = i;
                        bestTeam = target.team__abbrName;
                        bestGap = gap;
                        tied = false;
                    } else if (gap == bestGap) {
                        tied = true;
                    }
                }
            }
            if (bestIndex < 0 || tied) break;
            passing.set(bestIndex, onTeam(passing.get(bestIndex), bestTeam));
        }
        Map<String, String> passingTeams = passing.stream().collect(Collectors.toMap(p -> p.player__rosterId, p -> p.team__abbrName));
        rushing = dedupeByPlayer(rushing, r -> r.player__rosterId, r -> r.team__abbrName, r -> r.rushTotalYds,
                abbr -> contexts.containsKey(abbr) ? contexts.get(abbr).offTotalRushYds : null, passingTeams);
        rushing = rushing.stream().map(r -> passingTeams.containsKey(r.player__rosterId)
                && !r.team__abbrName.equals(passingTeams.get(r.player__rosterId))
                ? onTeam(r, passingTeams.get(r.player__rosterId)) : r).toList();
        return new WeeklyStats(passing, rushing);
    }

    private NsPassingStat onTeam(NsPassingStat stat, String team) {
        var copy = new NsPassingStat();
        copy.player__rosterId = stat.player__rosterId;
        copy.player__fullName = stat.player__fullName;
        copy.player__position = stat.player__position;
        copy.passerAvgRating = stat.passerAvgRating;
        copy.passTotalAtt = stat.passTotalAtt;
        copy.passTotalComp = stat.passTotalComp;
        copy.passTotalYds = stat.passTotalYds;
        copy.passTotalTDs = stat.passTotalTDs;
        copy.passTotalInts = stat.passTotalInts;
        copy.passTotalSacks = stat.passTotalSacks;
        copy.team__abbrName = team;
        return copy;
    }

    private NsRushingStat onTeam(NsRushingStat stat, String team) {
        var copy = new NsRushingStat();
        copy.player__rosterId = stat.player__rosterId;
        copy.player__fullName = stat.player__fullName;
        copy.player__position = stat.player__position;
        copy.rushTotalAtt = stat.rushTotalAtt;
        copy.rushTotalYds = stat.rushTotalYds;
        copy.rushTotalTDs = stat.rushTotalTDs;
        copy.rushTotalFum = stat.rushTotalFum;
        copy.team__abbrName = team;
        return copy;
    }

    private <T> List<T> dedupeByPlayer(List<T> stats, Function<T, String> rosterId, Function<T, String> team,
                                      ToIntFunction<T> yards, Function<String, Integer> teamYards, Map<String, String> preferredTeams) {
        Map<String, Integer> rawYards = new HashMap<>();
        stats.forEach(s -> rawYards.merge(team.apply(s), yards.applyAsInt(s), Integer::sum));
        Map<String, T> selected = new LinkedHashMap<>();
        Map<String, Long> distances = new HashMap<>();
        for (T stat : stats) {
            String id = rosterId.apply(stat);
            String abbr = team.apply(stat);
            Integer target = teamYards.apply(abbr);
            long distance = preferredTeams.containsKey(id) ? (abbr.equals(preferredTeams.get(id)) ? 0 : Long.MAX_VALUE)
                    : target != null ? Math.abs((long) rawYards.get(abbr) - target) : Long.MAX_VALUE;
            if (!selected.containsKey(id) || distance < distances.get(id)) {
                selected.put(id, stat);
                distances.put(id, distance);
            }
        }
        return new ArrayList<>(selected.values());
    }

    private QbGameStatEntity newRow(String id, String name, String abbr, Map<String, TeamEntity> teams, int season, int week) {
        if (id == null || id.isBlank() || name == null) throw new IllegalArgumentException("Missing QB identity");
        QbGameStatEntity row = new QbGameStatEntity();
        row.setRosterId(id);
        row.setPlayerName(name);
        row.setTeam(Objects.requireNonNull(teams.get(abbr), "Unknown team " + abbr));
        row.setSeasonIndex(season);
        row.setStageIndex(1);
        row.setWeekIndex(week);
        return row;
    }
}
