package com.rzs.stats.playoffs;

import org.junit.jupiter.api.Test;

import java.util.*;

import static com.rzs.stats.playoffs.PlayoffPictureService.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

class PlayoffReconcileTest {
    private static final List<String> TRUE = List.of("A", "B", "C", "D", "E", "F", "G");
    private static final List<String> ENGINE = List.of("A", "C", "D", "B", "G", "E", "F", "H", "I");

    @Test
    void noGamesKeepEngineSeeds() {
        var result = reconcile(ENGINE, List.of());
        assertThat(order(result)).isEqualTo(ENGINE.subList(0, 7));
        assertThat(result.seeds()).allSatisfy(s -> assertThat(s.source()).isEqualTo(Source.ENGINE));
        assertThat(result.displaced()).isEmpty();
        assertThat(result.promoted()).isEmpty();
    }

    @Test
    void wildCardPairingsKeepTheClosestEngineHostOrderAndInferTheBye() {
        var result = reconcile(ENGINE, wild(7, true));
        assertThat(order(result)).containsExactly("A", "C", "D", "B", "G", "E", "F");
        assertThat(result.seeds()).allSatisfy(s -> assertThat(s.source()).isEqualTo(Source.INFERRED));
    }

    @Test
    void everyWinnerCombinationUsesAllConsistentHostOrders() {
        for (int mask = 0; mask < 8; mask++) {
            var games = divisional(mask, true);
            var candidates = candidates(games);
            assertThat(candidates).hasSize(mask == 0 || mask == 7 ? 1 : 3);
            var result = reconcile(ENGINE, games);
            assertThat(order(result)).isEqualTo(closest(candidates));
            assertThat(result.seeds().getFirst().source()).isEqualTo(Source.CONFIRMED);
            assertThat(result.seeds().subList(1, 7)).allSatisfy(s -> assertThat(s.source())
                    .isEqualTo(candidates.size() == 1 ? Source.CONFIRMED : Source.INFERRED));
            if (candidates.size() == 1) assertThat(order(result)).isEqualTo(TRUE);
        }
    }

    @Test
    void conferenceAndSuperBowlResultsDoNotResolveMixedWinnerSeeds() {
        var games = new ArrayList<>(divisional(3, true));
        var div = games.subList(3, 5);
        var winners = div.stream().map(Matchup::winner).sorted(Comparator.comparingInt(TRUE::indexOf)).toList();
        games.add(game(Round.CONFERENCE, winners.get(0), winners.get(1), true, true));
        games.add(game(Round.SUPER_BOWL, winners.getFirst(), "Z", true, true));
        assertThat(reconcile(ENGINE, games)).isEqualTo(reconcile(ENGINE, divisional(3, true)));
    }

    @Test
    void divisionalPairingsCarryTheSameEvidenceWithoutWildCardScores() {
        for (int mask = 0; mask < 8; mask++) {
            assertThat(reconcile(ENGINE, divisional(mask, false))).isEqualTo(reconcile(ENGINE, divisional(mask, true)));
        }
    }

    @Test
    void wildCardOutsidersReplaceAnEnginePlayoffTeam() {
        var games = wild(7, true).stream().map(g -> new Matchup(g.round(), g.home(),
                g.away().equals("G") ? "H" : g.away(), g.homeScore(), g.awayScore(), g.finished())).toList();
        var result = reconcile(ENGINE, games);
        assertThat(result.promoted()).containsExactly("H");
        assertThat(result.displaced()).containsExactly("G");
        assertThat(order(result)).contains("H").doesNotContain("G");
    }

    @Test
    void aCompleteWildCardRoundChoosesTheHighestUnseenEngineTeamForTheBye() {
        var games = List.of(game(Round.WILD_CARD, "B", "H", true, true),
                game(Round.WILD_CARD, "C", "I", true, true), game(Round.WILD_CARD, "D", "E", true, true));
        var result = reconcile(ENGINE, games);
        assertThat(result.seeds().getFirst()).isEqualTo(new Seat(1, "A", Source.INFERRED));
        assertThat(result.displaced()).containsExactly("G", "F");
        assertThat(result.promoted()).containsExactly("H", "I");
    }

    @Test
    void divisionalPairingsCanRevealADifferentByeTeam() {
        var games = divisional(7, true).stream().map(g -> new Matchup(g.round(),
                g.home().equals("A") ? "H" : g.home(), g.away(), g.homeScore(), g.awayScore(), g.finished())).toList();
        var result = reconcile(ENGINE, games);
        assertThat(result.seeds().getFirst()).isEqualTo(new Seat(1, "H", Source.CONFIRMED));
        assertThat(result.displaced()).containsExactly("A");
        assertThat(result.promoted()).containsExactly("H");
    }

    @Test
    void twoWildCardGamesLeaveUnseenTeamsWithEngineSources() {
        var games = wild(7, true).subList(0, 2);
        var result = reconcile(ENGINE, games);
        assertThat(order(result)).containsExactly("A", "C", "D", "B", "G", "E", "F");
        assertThat(result.seeds()).allSatisfy(s -> assertThat(s.source()).isEqualTo(
                Set.of("A", "D", "E").contains(s.team()) ? Source.ENGINE : Source.INFERRED));
    }

    @Test
    void divisionalPairingsProvideEvidenceWhenWildCardGamesAreMissing() {
        var games = List.of(game(Round.DIVISIONAL, "A", "D", true, false),
                game(Round.DIVISIONAL, "B", "C", true, false));
        assertThatCode(() -> reconcile(ENGINE, games)).doesNotThrowAnyException();
        var result = reconcile(ENGINE, games);
        assertThat(order(result)).containsExactly("A", "B", "C", "D", "G", "E", "F");
        assertThat(result.seeds().subList(0, 4)).allSatisfy(s -> assertThat(s.source()).isNotEqualTo(Source.ENGINE));
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans = {true, false})
    void partialWildCardPairingsAllowTheMissingGamesWinnerInTheDivisionalRound(boolean finished) {
        var games = List.of(game(Round.WILD_CARD, "B", "G", true, finished),
                game(Round.WILD_CARD, "C", "F", true, finished),
                game(Round.DIVISIONAL, "A", "D", true, false),
                game(Round.DIVISIONAL, "B", "C", true, false));
        var result = reconcile(ENGINE, games);
        assertThat(order(result)).containsExactlyElementsOf(TRUE);
        assertThat(result.seeds().getFirst().source()).isEqualTo(Source.CONFIRMED);
    }

    @Test
    void oneDivisionalPairingProvidesEvidenceWhenWildCardGamesAreMissing() {
        var result = reconcile(ENGINE, List.of(game(Round.DIVISIONAL, "A", "D", true, false)));
        assertThat(order(result)).isEqualTo(ENGINE.subList(0, 7));
        assertThat(result.seeds().getFirst().source()).isEqualTo(Source.INFERRED);
    }

    @Test
    void oneDivisionalGameConstrainsTheLowestRemainingOpponent() {
        var games = new ArrayList<>(divisional(7, true));
        games.removeLast();
        var result = reconcile(ENGINE, games);
        assertThat(result.seeds().getFirst()).isEqualTo(new Seat(1, "A", Source.CONFIRMED));
        assertThat(order(result).indexOf("D")).isGreaterThan(order(result).indexOf("B"));
        assertThat(order(result).indexOf("D")).isGreaterThan(order(result).indexOf("C"));
    }

    @Test
    void contradictoryOrMalformedEvidenceAlwaysFallsBackToTheEngine() {
        var cases = new ArrayList<List<Matchup>>();
        cases.add(List.of(game(Round.WILD_CARD, "B", "Z", true, true)));
        cases.add(List.of(game(Round.WILD_CARD, "B", "B", true, true)));
        cases.add(List.of(new Matchup(Round.WILD_CARD, "B", "G", 0, 0, true)));
        cases.add(List.of(game(Round.WILD_CARD, "B", "G", true, true), game(Round.WILD_CARD, "B", "F", true, true)));
        var four = new ArrayList<>(wild(7, true));
        four.add(game(Round.WILD_CARD, "H", "I", true, true));
        cases.add(four);
        var later = new ArrayList<>(wild(7, true));
        later.add(game(Round.DIVISIONAL, "H", "I", true, true));
        cases.add(later);
        var loser = new ArrayList<>(wild(7, true));
        loser.add(game(Round.DIVISIONAL, "A", "G", true, true));
        cases.add(loser);
        var byeAway = new ArrayList<>(wild(7, true));
        byeAway.add(game(Round.DIVISIONAL, "D", "A", true, true));
        cases.add(byeAway);
        cases.add(List.of(game(Round.DIVISIONAL, "A", "B", true, true), game(Round.DIVISIONAL, "C", "D", true, true),
                game(Round.DIVISIONAL, "E", "F", true, true)));
        cases.add(List.of(game(Round.CONFERENCE, "A", "B", true, true), game(Round.CONFERENCE, "C", "D", true, true)));
        var duplicateDiv = new ArrayList<>(wild(7, true));
        duplicateDiv.add(game(Round.DIVISIONAL, "A", "B", true, true));
        duplicateDiv.add(game(Round.DIVISIONAL, "A", "C", true, true));
        cases.add(duplicateDiv);
        var badConf = new ArrayList<>(divisional(7, true));
        badConf.add(game(Round.CONFERENCE, "A", "D", true, true));
        cases.add(badConf);
        var badBowl = new ArrayList<>(divisional(7, true));
        badBowl.add(game(Round.CONFERENCE, "A", "B", true, true));
        badBowl.add(game(Round.SUPER_BOWL, "B", "Z", true, true));
        cases.add(badBowl);
        for (var games : cases) {
            assertThatCode(() -> reconcile(ENGINE, games)).doesNotThrowAnyException();
            assertThat(reconcile(ENGINE, games)).isEqualTo(reconcile(ENGINE, List.of()));
        }
        assertThat(reconcile(ENGINE, null)).isEqualTo(reconcile(ENGINE, List.of()));
        assertThatCode(() -> reconcile(null, List.of())).doesNotThrowAnyException();
    }

    @Test
    void tooManyConsistentBracketsFallBackToTheEngine() {
        var games = List.of(game(Round.CONFERENCE, "H", "I", true, false));
        assertThat(reconcile(ENGINE, games)).isEqualTo(reconcile(ENGINE, List.of()));
    }

    private static List<String> order(Reconciled result) { return result.seeds().stream().map(Seat::team).toList(); }

    private static Matchup game(Round round, String home, String away, boolean homeWins, boolean finished) {
        return new Matchup(round, home, away, homeWins ? 24 : 17, homeWins ? 17 : 24, finished);
    }

    private static List<Matchup> wild(int mask, boolean finished) {
        return List.of(game(Round.WILD_CARD, "B", "G", (mask & 1) != 0, finished),
                game(Round.WILD_CARD, "C", "F", (mask & 2) != 0, finished),
                game(Round.WILD_CARD, "D", "E", (mask & 4) != 0, finished));
    }

    private static List<Matchup> divisional(int mask, boolean finished) {
        var games = new ArrayList<>(wild(mask, finished));
        var winners = games.stream().map(Matchup::winner).sorted(Comparator.comparingInt(TRUE::indexOf)).toList();
        games.add(game(Round.DIVISIONAL, "A", winners.getLast(), true, true));
        games.add(game(Round.DIVISIONAL, winners.getFirst(), winners.get(1), true, true));
        return games;
    }

    private static List<List<String>> candidates(List<Matchup> games) {
        var result = new ArrayList<List<String>>();
        var wild = games.subList(0, 3);
        for (int a = 2; a <= 4; a++) for (int b = 2; b <= 4; b++) for (int c = 2; c <= 4; c++) {
            if (a == b || a == c || b == c) continue;
            var order = new ArrayList<>(Collections.nCopies(7, "A"));
            var slots = List.of(a, b, c);
            for (int i = 0; i < 3; i++) {
                order.set(slots.get(i) - 1, wild.get(i).home());
                order.set(8 - slots.get(i), wild.get(i).away());
            }
            var div = games.subList(3, 5);
            var remaining = div.stream().flatMap(g -> java.util.stream.Stream.of(g.home(), g.away())).toList();
            var lowest = Collections.max(remaining, Comparator.comparingInt(order::indexOf));
            if (div.stream().allMatch(g -> order.indexOf(g.home()) < order.indexOf(g.away())
                    && (!g.home().equals("A") || g.away().equals(lowest)))) result.add(order);
        }
        return result;
    }

    private static List<String> closest(List<List<String>> candidates) {
        return Collections.min(candidates, (a, b) -> {
            for (int i = 0; i < 7; i++) {
                int difference = Integer.compare(ENGINE.indexOf(a.get(i)), ENGINE.indexOf(b.get(i)));
                if (difference != 0) return difference;
            }
            return 0;
        });
    }
}
