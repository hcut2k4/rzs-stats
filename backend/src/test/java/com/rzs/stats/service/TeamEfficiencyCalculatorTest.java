package com.rzs.stats.service;

import com.rzs.stats.model.entity.TeamGameStatEntity;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import static org.assertj.core.api.Assertions.assertThat;

class TeamEfficiencyCalculatorTest {
    private final TeamEfficiencyCalculator calculator = new TeamEfficiencyCalculator();

    @Test
    void attributesOnlyTheOffensiveShareOfExtraPoints() {
        var row = new TeamGameStatEntity();
        row.setPassTds(4);
        row.setRushTds(2);
        row.setXpAtt(7);
        row.setXpMade(7);
        row.setFgMade(2);
        assertThat(calculator.offensivePoints(row)).isEqualTo(42 + 3 * 2);
    }

    @Test
    void creditsEveryExtraPointWhenAttemptsEqualOffensiveTouchdowns() {
        var row = new TeamGameStatEntity();
        row.setPassTds(3);
        row.setXpAtt(3);
        row.setXpMade(2);
        assertThat(calculator.offensivePoints(row)).isEqualTo(20);
    }

    @Test
    void zeroConversionAttemptsContributeNoExtraPoints() {
        var row = new TeamGameStatEntity();
        row.setRushTds(2);
        row.setXpMade(1);
        row.setTwoPtConv(1);
        assertThat(calculator.offensivePoints(row)).isEqualTo(12);
    }

    @Test
    void successfulTwoPointConversionsCountTwice() {
        var row = new TeamGameStatEntity();
        row.setRushTds(3);
        row.setXpAtt(1);
        row.setXpMade(1);
        row.setTwoPtAtt(2);
        row.setTwoPtConv(2);
        assertThat(calculator.offensivePoints(row)).isEqualTo(23);
        row.setTwoPtAtt(3);
        assertThat(calculator.offensivePoints(row)).isEqualTo(18 + 5 * 3.0 / 4);
    }

    @Test
    void countsDrivesByTheirEndingAndPlaysIncludeSacks() {
        var row = new TeamGameStatEntity();
        row.setPassTds(2);
        row.setRushTds(1);
        row.setFgAtt(2);
        row.setPunts(4);
        row.setIntsLost(1);
        row.setFumLost(1);
        row.setFourthAtt(3);
        row.setFourthConv(1);
        row.setPassAtt(30);
        row.setRushAtt(20);
        row.setSacks(3);
        assertThat(calculator.drives(row)).isEqualTo(13);
        assertThat(calculator.plays(row)).isEqualTo(53);
        row.setFourthConv(4);
        assertThat(calculator.drives(row)).isEqualTo(11);
    }

    @Test
    void seasonRatesDivideSummedComponentsInsteadOfAveragingGames() {
        var a = new TeamGameStatEntity();
        a.setPassTds(1);
        a.setXpAtt(1);
        a.setXpMade(1);
        a.setPunts(1);
        a.setPassAtt(8);
        a.setRushAtt(1);
        a.setSacks(1);
        a.setTotalYds(100);
        a.setFirstDowns(3);
        a.setThirdAtt(2);
        a.setThirdConv(1);
        a.setRedZones(1);
        a.setRedZoneTds(1);
        a.setPlayerLinesMissing(false);
        var b = new TeamGameStatEntity();
        b.setPlayerLinesMissing(false);
        b.setFgAtt(1);
        b.setFgMade(1);
        b.setPunts(5);
        b.setIntsLost(1);
        b.setFumLost(1);
        b.setPassAtt(30);
        b.setRushAtt(7);
        b.setSacks(3);
        b.setTotalYds(200);
        b.setFirstDowns(9);
        b.setThirdAtt(8);
        b.setThirdConv(2);
        b.setRedZones(3);
        b.setRedZoneTds(1);
        var totals = new TeamEfficiencyCalculator.Totals();
        calculator.add(totals, a, false);
        calculator.add(totals, b, false);
        var side = calculator.side(totals, true);
        assertThat(side.drives()).isEqualTo(10);
        assertThat(side.plays()).isEqualTo(50);
        assertThat(side.pointsPerDrive()).isEqualTo(10.0 / 10);
        assertThat(side.pointsPerPlay()).isEqualTo(10.0 / 50);
        assertThat(side.yardsPerPlay()).isEqualTo(300.0 / 50);
        assertThat(side.seriesRate()).isEqualTo(13.0 / 22);
        assertThat(side.thirdDownRate()).isEqualTo(3.0 / 10);
        assertThat(side.redZoneTdRate()).isEqualTo(2.0 / 4);
        assertThat(side.giveawayRate()).isEqualTo(2.0 / 10);
        assertThat(side.sackRate()).isEqualTo(4.0 / 42);
    }

    @Test
    void playedGamesSubtractTouchdownsFromOutsideTheRedZone() {
        var row = new TeamGameStatEntity();
        row.setPassTds(2);
        row.setRushTds(1);
        row.setRedZones(4);
        row.setRedZoneTds(1);
        var totals = new TeamEfficiencyCalculator.Totals();
        calculator.add(totals, row, false);
        assertThat(calculator.side(totals, true).redZoneTdRate()).isEqualTo(1.0 / 2);
    }

    @Test
    void simmedGamesKeepAFieldGoalTripEvenWithALongTouchdown() {
        var row = new TeamGameStatEntity();
        row.setPassTds(1);
        row.setRedZones(1);
        row.setFgAtt(1);
        row.setFgMade(1);
        var played = new TeamEfficiencyCalculator.Totals();
        var simmed = new TeamEfficiencyCalculator.Totals();
        calculator.add(played, row, false);
        calculator.add(simmed, row, true);
        assertThat(calculator.side(played, true).redZoneTdRate()).isNull();
        assertThat(calculator.side(simmed, true).redZoneTdRate()).isZero();
    }

    @ParameterizedTest
    @CsvSource(value = {"4,6,false", "7,7,false", "7,8,true", "11,11,true", "null,null,false", "null,14,false", "15,null,true"},
            nullValues = "null")
    void simmedClassificationUsesBothTeamsAndTreatsUnknownCountsAsZero(Integer home, Integer away, boolean simmed) {
        var a = new TeamGameStatEntity();
        var b = new TeamGameStatEntity();
        a.setCatchesAllowed(home);
        b.setCatchesAllowed(away);
        assertThat(calculator.simmed(a, b)).isEqualTo(simmed);
    }

    @Test
    void redZoneTripsNeverDropBelowRedZoneTouchdowns() {
        var row = new TeamGameStatEntity();
        row.setPassTds(4);
        row.setRedZones(1);
        row.setRedZoneTds(1);
        var totals = new TeamEfficiencyCalculator.Totals();
        calculator.add(totals, row, false);
        assertThat(calculator.side(totals, true).redZoneTdRate()).isEqualTo(1.0);
    }

    @Test
    void everyRateIsNullWithoutAnyTotals() {
        var side = calculator.side(new TeamEfficiencyCalculator.Totals(), true);
        assertThat(side.drives()).isZero();
        assertThat(side.plays()).isNull();
        assertThat(side.playGames()).isZero();
        assertThat(side.pointsPerDrive()).isNull();
        assertThat(side.pointsPerPlay()).isNull();
        assertThat(side.yardsPerPlay()).isNull();
        assertThat(side.seriesRate()).isNull();
        assertThat(side.thirdDownRate()).isNull();
        assertThat(side.redZoneTdRate()).isNull();
        assertThat(side.giveawayRate()).isNull();
        assertThat(side.sackRate()).isNull();
    }

    private TeamGameStatEntity game(int passAtt, int yards) {
        var row = new TeamGameStatEntity();
        row.setPassTds(1);
        row.setPunts(3);
        row.setPlayerLinesMissing(false);
        row.setPassAtt(passAtt);
        row.setRushAtt(10);
        row.setSacks(2);
        row.setTotalYds(yards);
        return row;
    }

    @Test
    void gamesWithMissingPlayerLinesStayInDriveNumbersButNotPerPlayNumbers() {
        var flagged = game(1, 400);
        flagged.setPlayerLinesMissing(true);
        var totals = new TeamEfficiencyCalculator.Totals();
        calculator.add(totals, game(28, 200), false);
        calculator.add(totals, game(0, 400), false);
        calculator.add(totals, game(28, 200), false);
        calculator.add(totals, flagged, false);
        var side = calculator.side(totals, true);
        assertThat(side.drives()).isEqualTo(16);
        assertThat(side.pointsPerDrive()).isEqualTo(24.0 / 16);
        assertThat(side.playGames()).isEqualTo(2);
        assertThat(side.plays()).isEqualTo(80);
        assertThat(side.yardsPerPlay()).isEqualTo(400.0 / 80);
        assertThat(side.pointsPerPlay()).isEqualTo(12.0 / 80);
        assertThat(side.sackRate()).isEqualTo(4.0 / 60);
    }

    @Test
    void unflaggedSeason103GamesAreExcludedFromPerPlayNumbers() {
        var row = game(28, 200);
        row.setPlayerLinesMissing(null);
        var totals = new TeamEfficiencyCalculator.Totals();
        calculator.add(totals, row, false);
        assertThat(calculator.side(totals, false).yardsPerPlay()).isNull();
        row.setSeasonIndex(1);
        assertThat(calculator.hasPlayLines(row)).isTrue();
    }

    @Test
    void perPlayNumbersAreNullWhenFewerThanHalfTheGamesHaveFullLines() {
        var totals = new TeamEfficiencyCalculator.Totals();
        calculator.add(totals, game(28, 200), false);
        calculator.add(totals, game(0, 400), false);
        calculator.add(totals, game(0, 400), false);
        var side = calculator.side(totals, true);
        assertThat(side.playGames()).isZero();
        assertThat(side.plays()).isNull();
        assertThat(side.yardsPerPlay()).isNull();
        assertThat(side.pointsPerPlay()).isNull();
        assertThat(side.sackRate()).isNull();
    }

    @Test
    void withoutDriveCountsOnlyTheDriveNumbersAreNull() {
        var row = game(28, 200);
        row.setThirdAtt(10);
        row.setThirdConv(4);
        var totals = new TeamEfficiencyCalculator.Totals();
        calculator.add(totals, row, false);
        var side = calculator.side(totals, false);
        assertThat(side.drives()).isNull();
        assertThat(side.pointsPerDrive()).isNull();
        assertThat(side.seriesRate()).isNull();
        assertThat(side.giveawayRate()).isNull();
        assertThat(side.thirdDownRate()).isEqualTo(0.4);
        assertThat(side.yardsPerPlay()).isEqualTo(5.0);
    }
}
