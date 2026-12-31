package com.rzs.stats.service;

import com.rzs.stats.model.entity.TeamGameStatEntity;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class WinExpectancyCalculatorTest {
    private final WinExpectancyCalculator calculator = new WinExpectancyCalculator();

    @Test
    void opposingProbabilitiesSumToOne() {
        var home = row(185, 10, 5, 1, 1, 2);
        var away = row(334, 24, 10, 7, 0, 0);
        var result = calculator.calculate(home, away);
        assertThat(result.home().turnovers()).isEqualTo(3);
        assertThat(result.home().series()).isEqualTo(17);
        assertThat(result.homeWinProbability() + result.awayWinProbability()).isEqualTo(1.0);
        assertThat(calculator.calculate(away, home).homeWinProbability())
                .isCloseTo(result.awayWinProbability(), within(1e-12));
    }

    @Test
    void identicalBoxScoresGiveEachTeamAnExactHalfChance() {
        var stats = row(185, 10, 5, 1, 1, 0);
        var result = calculator.calculate(stats, stats);
        assertThat(result.homeWinProbability()).isEqualTo(0.5);
        assertThat(result.awayWinProbability()).isEqualTo(0.5);
    }

    @Test
    void missingRowsAndNonpositiveSeriesHaveNoProbability() {
        var valid = row(185, 10, 5, 1, 0, 0);
        assertThat(calculator.calculate(null, valid)).isNull();
        assertThat(calculator.calculate(valid, null)).isNull();
        assertThat(calculator.calculate(new TeamGameStatEntity(), valid)).isNull();
        assertThat(calculator.calculate(valid, row(0, 0, 0, 1, 0, 0))).isNull();
    }

    @Test
    void chargersBoxScoreAgainstDallasGivesAboutThirteenPercent() {
        var result = calculator.calculate(row(185, 10, 5, 1, 0, 0), row(334, 24, 10, 7, 0, 0));
        assertThat(result.homeWinProbability()).isCloseTo(0.1289, within(0.0005));
        assertThat(result.home().series()).isEqualTo(14);
        assertThat(result.away().series()).isEqualTo(27);
    }

    private TeamGameStatEntity row(int yards, int firstDowns, int thirdAtt, int thirdConv, int ints, int fumbles) {
        var row = new TeamGameStatEntity();
        row.setTotalYds(yards);
        row.setFirstDowns(firstDowns);
        row.setThirdAtt(thirdAtt);
        row.setThirdConv(thirdConv);
        row.setIntsLost(ints);
        row.setFumLost(fumbles);
        return row;
    }
}
