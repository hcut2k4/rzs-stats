package com.rzs.stats.playoffs;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonValue;
import com.rzs.stats.service.EloService;
import com.rzs.stats.repository.GameRepository;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

@Service
public class PlayoffPictureService {
    public record Picture(int season, String rules, Integer throughWeek, Integer nextWeek,
                          int gamesPlayed, int gamesRemaining, List<Conference> conferences, List<PlayoffGame> playoffGames) {
        public boolean hasOdds() {
            return conferences.stream().anyMatch(c -> java.util.stream.Stream.concat(c.seeds().stream(), c.hunt().stream())
                    .anyMatch(row -> row.odds() != null));
        }
    }
    public record PlayoffGame(String round, String conference, EloService.Team home, EloService.Team away,
                              Integer homeScore, Integer awayScore, @JsonProperty("final") boolean finished) {}
    public record Conference(String name, List<Row> seeds, List<Row> hunt) {}
    public record Row(@JsonInclude(JsonInclude.Include.NON_NULL) Integer seed,
                      @JsonInclude(JsonInclude.Include.NON_NULL) Integer rank,
                      EloService.Team team, String division, int divisionRank, boolean divisionWinner,
                      int wins, int losses, int ties, Integer otherRulesSeed, List<String> reasons,
                      @JsonInclude(JsonInclude.Include.NON_NULL) Source seedSource,
                      @JsonInclude(JsonInclude.Include.NON_NULL) OddsService.Odds odds) {}

    @org.springframework.beans.factory.annotation.Value("${playoffs.nfl-comparison:false}")
    private boolean nflComparison;

    private final SeasonStateLoader loader;
    private final OddsService odds;
    private final GameRepository games;

    public PlayoffPictureService(SeasonStateLoader loader, OddsService odds, GameRepository games) {
        this.loader = loader;
        this.odds = odds;
        this.games = games;
    }

    @Cacheable(value = "playoffPicture", unless = "!#result.hasOdds()")
    public Picture picture(Integer season, String rules) {
        if (!rules.equals("madden") && !rules.equals("nfl")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Rules must be madden or nfl");
        }
        var state = loader.load(season);
        var schedule = playoffGames(state);
        var result = seed(state, rules);
        return picture(state, rules, result, schedule, nflComparison);
    }

    Picture picture(SeasonStateLoader.State state, String rules, PlayoffSeeding.Result result,
                    Schedule schedule, boolean comparison) {
        var display = displaySeeds(result, schedule.matchups());
        var otherSeeds = new HashMap<String, Integer>();
        if (comparison) {
            var other = SimulationService.seed(state.teams(), state.completedGames(),
                    rules.equals("madden") ? SimulationService.Rules.NFL : SimulationService.Rules.MADDEN);
            other.conferences().values().stream().flatMap(Collection::stream)
                    .filter(r -> r.position() <= 7 && r.teams().size() == 1)
                    .forEach(r -> otherSeeds.put(r.teams().iterator().next(), r.position()));
        }
        var reasons = new TiebreakExplainer().explain(result, state.identities());
        var teams = new HashMap<String, PlayoffSeeding.Team>();
        state.teams().forEach(t -> teams.put(t.abbr(), t));
        var baseline = new HashMap<String, OddsService.Odds>();
        try {
            var response = odds.available(state.season(), rules);
            if (response != null) response.conferences().forEach(c -> c.teams().forEach(r -> baseline.put(r.team().abbrName(), r.odds())));
        } catch (RuntimeException e) {
            org.slf4j.LoggerFactory.getLogger(PlayoffPictureService.class).warn("Picture odds unavailable for season {}", state.season(), e);
        }
        var conferences = new ArrayList<Conference>();
        result.conferences().forEach((name, ranks) -> {
            var seeds = new ArrayList<Row>();
            var hunt = new ArrayList<Row>();
            var engineOrder = engineOrder(ranks);
            var reconciled = display.get(name);
            var seats = new HashMap<String, Seat>();
            reconciled.seeds().forEach(seat -> seats.put(seat.team(), seat));
            var order = new ArrayList<>(reconciled.seeds().stream().map(Seat::team).toList());
            engineOrder.stream().filter(team -> !seats.containsKey(team)).forEach(order::add);
            for (int i = 0; i < order.size(); i++) {
                var abbr = order.get(i);
                var record = result.records().get(abbr);
                int position = i + 1;
                int enginePosition = engineOrder.indexOf(abbr) + 1;
                boolean changed = (position <= 7 || enginePosition <= 7) && position != enginePosition;
                int divisionRank = result.divisionRanks().get(abbr).position();
                var row = new Row(position <= 7 ? position : null, position > 7 ? position : null,
                        state.identities().get(abbr), teams.get(abbr).division(), divisionRank,
                        (changed ? position <= 4 : divisionRank == 1), record.wins(), record.losses(), record.ties(),
                        changed ? null : otherSeeds.get(abbr), changed
                                ? List.of("This team's seed comes from the actual playoff matchups.")
                                : reasons.getOrDefault(abbr, List.of()),
                        position <= 7 ? seats.get(abbr).source() : null, baseline.get(abbr));
                (position <= 7 ? seeds : hunt).add(row);
            }
            conferences.add(new Conference(name, List.copyOf(seeds), List.copyOf(hunt)));
        });
        return new Picture(state.season(), rules, state.throughWeek(), state.nextWeek(), state.completedGames().size(),
                state.remainingGames().size(), List.copyOf(conferences), schedule.rows());
    }

    record Schedule(List<PlayoffGame> rows, List<Matchup> matchups) {}

    Schedule playoffGames(SeasonStateLoader.State state) { return playoffGames(state, games); }

    private static Schedule playoffGames(SeasonStateLoader.State state, GameRepository games) {
        var rows = new ArrayList<PlayoffGame>();
        var matchups = new ArrayList<Matchup>();
        for (var game : games.findPlayoffGames(state.season(), GameRepository.PLAYOFF_MIN_WEEK)) {
            String round = switch (game.getWeekIndex()) {
                case 18 -> "WILD_CARD";
                case 19 -> "DIVISIONAL";
                case 20 -> "CONFERENCE";
                case 22 -> "SUPER_BOWL";
                default -> null;
            };
            if (round == null || game.getHomeTeam() == null || game.getAwayTeam() == null) continue;
            var home = state.identities().get(Objects.toString(game.getHomeTeam().getAbbrName(), ""));
            var away = state.identities().get(Objects.toString(game.getAwayTeam().getAbbrName(), ""));
            if (home == null || away == null) continue;
            boolean finished = usableResult(game);
            matchups.add(new Matchup(Round.valueOf(round), home.abbrName(), away.abbrName(),
                    Objects.requireNonNullElse(game.getHomeScore(), 0), Objects.requireNonNullElse(game.getAwayScore(), 0),
                    finished));
            rows.add(new PlayoffGame(round, round.equals("SUPER_BOWL") ? null : game.getHomeTeam().getConference(),
                    home, away, finished ? game.getHomeScore() : null, finished ? game.getAwayScore() : null, finished));
        }
        return new Schedule(List.copyOf(rows), List.copyOf(matchups));
    }

    private static boolean usableResult(com.rzs.stats.model.entity.GameEntity game) {
        return game.getStatus() != null && game.getStatus() >= 2 && game.getStatus() != 4
                && game.getHomeScore() != null && game.getAwayScore() != null;
    }

    private static PlayoffSeeding.Result seed(SeasonStateLoader.State state, String rules) {
        return rules.equals("madden") ? MaddenSeeding.madden27().seed(state.teams(), state.completedGames())
                : PlayoffSeeding.seedForPicture(state.teams(), state.completedGames());
    }

    Map<String, Map<String, Integer>> actualSeeds(SeasonStateLoader.State state, String rules) {
        return actualSeeds(state, seed(state, rules), games);
    }

    static PlayoffSeeding.Result settledSeeds(SeasonStateLoader.State state, String rules, GameRepository games) {
        var result = seed(state, rules);
        var actual = actualSeeds(state, result, games);
        if (actual.isEmpty()) return result;
        var conferences = new HashMap<>(result.conferences());
        var divisions = new HashMap<>(result.divisionRanks());
        actual.forEach((conference, seeds) -> {
            var order = engineOrder(result.conferences().get(conference)).stream()
                    .sorted(Comparator.comparingInt(team -> seeds.getOrDefault(team, 8))).toList();
            var ranks = new ArrayList<PlayoffSeeding.Rank>();
            for (int i = 0; i < order.size(); i++) {
                String team = order.get(i);
                ranks.add(new PlayoffSeeding.Rank(i + 1, Set.of(team), PlayoffSeeding.Status.RESOLVED, null));
                int divisionRank = i < 4 ? 1 : Math.max(2, divisions.get(team).position());
                divisions.put(team, new PlayoffSeeding.Rank(divisionRank, Set.of(team), PlayoffSeeding.Status.RESOLVED, null));
            }
            conferences.put(conference, List.copyOf(ranks));
        });
        return new PlayoffSeeding.Result(conferences, divisions, result.records(), result.trace(),
                result.unresolvedConferences(), result.pointTies());
    }

    private static Map<String, Map<String, Integer>> actualSeeds(SeasonStateLoader.State state, PlayoffSeeding.Result result, GameRepository games) {
        var matchups = playoffGames(state, games).matchups();
        if (matchups.stream().filter(g -> g.round() == Round.WILD_CARD).count() < 3) return Map.of();
        var seeds = new HashMap<String, Map<String, Integer>>();
        result.conferences().forEach((conference, ranks) -> {
            var order = engineOrder(ranks);
            var members = new HashSet<>(order);
            if (matchups.stream().filter(g -> g.round() == Round.WILD_CARD
                    && (members.contains(g.home()) || members.contains(g.away()))).count() != 3) return;
            var reconciled = reconcile(order, matchups);
            if (reconciled.seeds().stream().allMatch(s -> s.source() == Source.ENGINE)) return;
            var positions = new HashMap<String, Integer>();
            reconciled.seeds().forEach(s -> positions.put(s.team(), s.seed()));
            seeds.put(conference, positions);
        });
        return seeds;
    }

    private static List<String> engineOrder(List<PlayoffSeeding.Rank> ranks) {
        return ranks.stream().sorted(Comparator.comparingInt(PlayoffSeeding.Rank::position))
                .flatMap(rank -> rank.teams().stream().sorted()).toList();
    }

    private Map<String, Reconciled> displaySeeds(PlayoffSeeding.Result result, List<Matchup> games) {
        var display = new HashMap<String, Reconciled>();
        result.conferences().forEach((name, ranks) -> display.put(name, reconcile(engineOrder(ranks), games)));
        return display;
    }

    enum Round { WILD_CARD, DIVISIONAL, CONFERENCE, SUPER_BOWL }
    public enum Source {
        ENGINE, CONFIRMED, INFERRED;
        @JsonValue public String value() { return name().toLowerCase(Locale.ROOT); }
    }
    record Matchup(Round round, String home, String away, int homeScore, int awayScore, boolean finished) {
        String winner() { return homeScore > awayScore ? home : away; }
        String loser() { return homeScore > awayScore ? away : home; }
    }
    record Seat(int seed, String team, Source source) {}
    record Reconciled(List<Seat> seeds, List<String> displaced, List<String> promoted) {}

    static Reconciled reconcile(List<String> engineOrder, List<Matchup> games) {
        try {
            var field = engineOrder.stream().limit(7).toList();
            var members = new HashSet<>(engineOrder);
            var relevant = games.stream().filter(g -> members.contains(g.home()) || members.contains(g.away())).toList();
            var rounds = new EnumMap<Round, List<Matchup>>(Round.class);
            for (var round : Round.values()) rounds.put(round, relevant.stream().filter(g -> g.round() == round).toList());
            var wild = rounds.get(Round.WILD_CARD).stream().sorted(Comparator.comparing(Matchup::home)).toList();
            var div = rounds.get(Round.DIVISIONAL);
            var conf = rounds.get(Round.CONFERENCE);
            if (wild.isEmpty() && div.isEmpty() && conf.isEmpty()) return engineSeeds(engineOrder);
            if (field.size() != 7 || members.size() != engineOrder.size()
                    || wild.size() > 3 || div.size() > 2 || conf.size() > 1) throw new IllegalArgumentException("Invalid playoff field");
            for (var entry : rounds.entrySet()) {
                var seen = new HashSet<String>();
                for (var g : entry.getValue()) {
                    if (!seen.add(g.home()) || !seen.add(g.away()) || (g.finished() && g.homeScore() == g.awayScore())
                            || (entry.getKey() != Round.SUPER_BOWL && (!members.contains(g.home()) || !members.contains(g.away()))))
                        throw new IllegalArgumentException("Invalid playoff pairing");
                }
            }
            var participants = participants(wild);
            var later = participants(div);
            later.addAll(participants(conf));
            later.removeAll(participants);
            var pool = new LinkedHashSet<>(later);
            field.stream().filter(t -> !participants.contains(t)).forEach(pool::add);
            var survivors = new ArrayList<List<String>>();
            permutations(List.of(2, 3, 4), wild.size(), slots -> {
                var base = new ArrayList<String>(Collections.nCopies(7, null));
                for (int i = 0; i < wild.size(); i++) {
                    base.set(slots.get(i) - 1, wild.get(i).home());
                    base.set(8 - slots.get(i), wild.get(i).away());
                }
                var open = new ArrayList<Integer>();
                for (int i = 0; i < 7; i++) if (base.get(i) == null) open.add(i);
                permutations(new ArrayList<>(pool), open.size(), fill -> {
                    if (!fill.containsAll(later)) return;
                    var order = new ArrayList<>(base);
                    for (int i = 0; i < open.size(); i++) order.set(open.get(i), fill.get(i));
                    if (consistent(order, wild, div, conf, rounds.get(Round.SUPER_BOWL))) survivors.add(order);
                    if (survivors.size() > 50_000) throw new IllegalArgumentException("Too many playoff orders");
                });
            });
            if (survivors.isEmpty()) throw new IllegalArgumentException("No consistent playoff order");
            var best = Collections.min(survivors, (a, b) -> {
                for (int i = 0; i < 7; i++) {
                    int comparison = Integer.compare(engineOrder.indexOf(a.get(i)), engineOrder.indexOf(b.get(i)));
                    if (comparison != 0) return comparison;
                }
                return 0;
            });
            var seen = participants(relevant);
            var seats = new ArrayList<Seat>();
            for (int i = 0; i < 7; i++) {
                int slot = i;
                var team = best.get(i);
                var source = !seen.contains(team) ? (wild.size() == 3 ? Source.INFERRED : Source.ENGINE)
                        : survivors.stream().allMatch(order -> order.get(slot).equals(team)) ? Source.CONFIRMED : Source.INFERRED;
                seats.add(new Seat(i + 1, team, source));
            }
            return new Reconciled(List.copyOf(seats), field.stream().filter(t -> !best.contains(t)).toList(),
                    best.stream().filter(t -> !field.contains(t)).toList());
        } catch (RuntimeException e) {
            org.slf4j.LoggerFactory.getLogger(PlayoffPictureService.class).warn("Cannot reconcile playoff seeds; using engine order", e);
            return engineSeeds(engineOrder);
        }
    }

    private static Reconciled engineSeeds(List<String> order) {
        var seats = new ArrayList<Seat>();
        if (order != null) for (int i = 0; i < Math.min(7, order.size()); i++) seats.add(new Seat(i + 1, order.get(i), Source.ENGINE));
        return new Reconciled(List.copyOf(seats), List.of(), List.of());
    }

    private static Set<String> participants(List<Matchup> games) {
        var teams = new HashSet<String>();
        games.forEach(g -> { teams.add(g.home()); teams.add(g.away()); });
        return teams;
    }

    private static <T> void permutations(List<T> values, int size, java.util.function.Consumer<List<T>> consume) {
        if (size == 0) { consume.accept(List.of()); return; }
        for (int i = 0; i < values.size(); i++) {
            var remaining = new ArrayList<>(values);
            var first = remaining.remove(i);
            permutations(remaining, size - 1, tail -> {
                var permutation = new ArrayList<T>();
                permutation.add(first);
                permutation.addAll(tail);
                consume.accept(permutation);
            });
        }
    }

    private static boolean consistent(List<String> order, List<Matchup> wild, List<Matchup> div,
                                      List<Matchup> conf, List<Matchup> bowl) {
        var seed = new HashMap<String, Integer>();
        for (int i = 0; i < order.size(); i++) seed.put(order.get(i), i + 1);
        String bye = order.getFirst();
        var eligible = wild.size() < 3 ? new HashSet<>(order) : participants(wild);
        eligible.add(bye);
        var divTeams = participants(div);
        for (var g : div) if ((!eligible.contains(g.home()) || !eligible.contains(g.away()))
                || seed.get(g.home()) >= seed.get(g.away())) return false;
        if (wild.stream().anyMatch(g -> g.finished() && divTeams.contains(g.loser()))) return false;
        Set<String> remaining = null;
        if (div.size() == 2) {
            if (!divTeams.contains(bye)) return false;
            for (var g : wild) if (divTeams.contains(g.home()) == divTeams.contains(g.away())) return false;
            for (int host = 2; host <= 4; host++) {
                if (divTeams.contains(order.get(host - 1)) == divTeams.contains(order.get(8 - host))) return false;
            }
            remaining = divTeams;
        } else if (wild.size() == 3 && wild.stream().allMatch(Matchup::finished)) {
            remaining = new HashSet<>();
            remaining.add(bye);
            for (var g : wild) remaining.add(g.winner());
        }
        if (remaining != null) {
            var lowest = Collections.max(remaining, Comparator.comparingInt(seed::get));
            for (var g : div) {
                if (g.home().equals(bye) || g.away().equals(bye)) {
                    if (!g.home().equals(bye) || !g.away().equals(lowest)) return false;
                } else if (g.home().equals(lowest) || g.away().equals(lowest)) return false;
            }
        }
        var confTeams = participants(conf);
        for (var g : conf) if (!seed.containsKey(g.home()) || !seed.containsKey(g.away())
                || seed.get(g.home()) >= seed.get(g.away())) return false;
        if (div.stream().anyMatch(g -> g.finished() && confTeams.contains(g.loser()))) return false;
        if (!conf.isEmpty() && div.size() == 2) {
            for (var g : div) if (confTeams.contains(g.home()) == confTeams.contains(g.away())) return false;
            if (div.stream().allMatch(Matchup::finished)
                    && !confTeams.equals(new HashSet<>(div.stream().map(Matchup::winner).toList()))) return false;
        }
        for (var g : conf) if (g.finished()) for (var sb : bowl) {
            String team = seed.containsKey(sb.home()) ? sb.home() : sb.away();
            if (!g.winner().equals(team)) return false;
        }
        return true;
    }

}
