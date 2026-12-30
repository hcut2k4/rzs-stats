# Release 1 review decisions (Dec 30, 2026)

Two independent model reviews of the whole release, then one more of the fixes. These are the calls made without asking first.

## Changed beyond the original backlog items

- **Season 103 clean-up only adds a flag.** The first version would have re-downloaded and rewritten that season's QB rows. NeonSportz now returns different roster IDs for some of them, which would have split all-time records. All seasons get the flag, not only 103.
- **Actual wild card matchups win.** Once all three games in a conference are known, seeds, chances, clinch marks, Path, What-If and title chances all use the real field, even if our tiebreaker picked a different last team in.
- **"Eliminated" needs proof.** If the elimination check is unavailable, a team shows as "Outside the field".
- **Proven results read 100% or 0%** on Path, Leverage, What-If and the team Playoff outlook, never >99% or <1%.
- **Division order** uses the division tiebreakers from the playoff engine; conference order can put the same two teams the other way round.
- **Finish times** are also recorded for a game that is already final the first time a sync sees it, if the season was already being tracked.
- **Elo Games** offers a button to the next scheduled round when the selected week has nothing left to play.
- **Final-week scenarios** wrap, one condition per line, joined with "or".

## Left alone on purpose

- **CSV files carry no explanatory notes.** That is the documented rule; Excel, image and AI exports do.
- **Spotting an incomplete box score is a rule of thumb** (75% of yards accounted for, a kicker listed when there was a touchdown, some attempts). About explains it.
- **The one-time flag backfill holds the sync once, after the first start.** It took about 95 seconds in rehearsal and about nine minutes in production, where the playoff caches were rebuilt at the end. Current games are saved first. A failed download is retried by the next sync and does not mark the sync failed.
- **For a few minutes during a deploy** the new page can talk to the old server or the reverse. No compatibility layer was added.
- **Title chances stay frozen** at the end of the regular season, and are labeled that way.
- **A scheduled game with no week number** from NeonSportz would still fail a sync, as before. None has been seen.

Open questions are in the [backlog](backlog.md) Inbox.
