package com.rzs.stats.service;

import com.rzs.stats.model.dto.TeamEfficiencyDto.Side;
import com.rzs.stats.model.entity.TeamGameStatEntity;
import org.springframework.stereotype.Component;
import java.util.Objects;

@Component
public class TeamEfficiencyCalculator {
    // Traded players' stat lines can leave a few catches allowed in played games.
    private static final int SIMMED_CATCHES_ALLOWED_CUTOFF = 15;

    public boolean simmed(TeamGameStatEntity a, TeamGameStatEntity b) {
        if (a == null || b == null) return false;
        return Objects.requireNonNullElse(a.getCatchesAllowed(), 0) + Objects.requireNonNullElse(b.getCatchesAllowed(), 0)
                >= SIMMED_CATCHES_ALLOWED_CUTOFF;
    }

    public static class Totals {
        int games, drives, firstDowns, touchdowns, thirdAtt, thirdConv, redZones, redZoneTds, giveaways;
        int playGames, plays, yards, sacks, passAtt;
        double points, playPoints;
    }

    public int touchdowns(TeamGameStatEntity r) { return r.getPassTds() + r.getRushTds(); }

    public int plays(TeamGameStatEntity r) { return r.getPassAtt() + r.getRushAtt() + r.getSacks(); }

    // Drives are never reported, so each one is counted by how it ended; end-of-half kneel-downs and
    // clock-outs are the only possessions this cannot see.
    public int drives(TeamGameStatEntity r) {
        return touchdowns(r) + r.getFgAtt() + r.getPunts() + r.getIntsLost() + r.getFumLost()
                + Math.max(0, r.getFourthAtt() - r.getFourthConv());
    }

    // Every touchdown earns one PAT try, so tries beyond our own touchdowns followed defensive or return
    // scores. Scale the PAT points down to the share that came after offensive touchdowns.
    public double offensivePoints(TeamGameStatEntity r) {
        int tries = r.getXpAtt() + r.getTwoPtAtt();
        double pat = tries == 0 ? 0.0
                : (r.getXpMade() + 2.0 * r.getTwoPtConv()) * Math.min(1.0, (double) touchdowns(r) / tries);
        return 6.0 * touchdowns(r) + 3.0 * r.getFgMade() + pat;
    }

    // Pass and rush attempts come only from player lines, so a game missing some would undercount its plays.
    public boolean hasPlayLines(TeamGameStatEntity r) {
        Boolean missing = r.getPlayerLinesMissing();
        return (Boolean.FALSE.equals(missing) || missing == null && r.getSeasonIndex() != 0)
                && r.getPassAtt() > 0 && r.getRushAtt() > 0;
    }

    public void add(Totals t, TeamGameStatEntity r, boolean simmed) {
        t.games++;
        t.drives += drives(r);
        t.points += offensivePoints(r);
        if (hasPlayLines(r)) {
            t.playGames++;
            t.plays += plays(r);
            t.playPoints += offensivePoints(r);
            t.yards += r.getTotalYds();
            t.sacks += r.getSacks();
            t.passAtt += r.getPassAtt();
        }
        t.firstDowns += r.getFirstDowns();
        t.touchdowns += touchdowns(r);
        t.thirdAtt += r.getThirdAtt();
        t.thirdConv += r.getThirdConv();
        // In played games, Madden counts a touchdown from outside the 20 as a red zone trip.
        int longTds = Math.max(0, touchdowns(r) - r.getRedZoneTds());
        t.redZones += simmed ? r.getRedZones() : Math.max(r.getRedZoneTds(), r.getRedZones() - longTds);
        t.redZoneTds += r.getRedZoneTds();
        t.giveaways += r.getIntsLost() + r.getFumLost();
    }

    public Side side(Totals t, boolean driveCounts) {
        boolean plays = t.playGames > 0 && t.playGames * 2 >= t.games;
        return new Side(driveCounts ? t.drives : null, plays ? t.plays : null, plays ? t.playGames : 0,
                driveCounts ? divide(t.points, t.drives) : null, plays ? divide(t.playPoints, t.plays) : null,
                plays ? divide(t.yards, t.plays) : null,
                driveCounts ? divide(t.firstDowns + t.touchdowns, t.firstDowns + t.drives) : null,
                divide(t.thirdConv, t.thirdAtt), divide(t.redZoneTds, t.redZones),
                driveCounts ? divide(t.giveaways, t.drives) : null,
                plays ? divide(t.sacks, t.passAtt + t.sacks) : null);
    }

    static Double divide(double numerator, double denominator) {
        return denominator == 0 ? null : numerator / denominator;
    }
}
