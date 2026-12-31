const ROUNDS = { 18: 'Wild Card', 19: 'Divisional', 20: 'Conference', 22: 'Super Bowl' }

export function weekLabel(stage, weekIndex) {
  if (stage === 2) return ROUNDS[weekIndex] ?? `Playoffs Week ${weekIndex + 1}`
  return `Week ${weekIndex + 1}`
}

export const weekName = weekIndex => weekLabel(weekIndex >= 18 ? 2 : 1, weekIndex)

const ROUND_ABBR = { 18: 'WC', 19: 'DIV', 20: 'CONF', 22: 'SB' }

export const shortWeekName = weekIndex => (weekIndex >= 18 ? ROUND_ABBR[weekIndex] ?? `P${weekIndex - 17}` : `W${weekIndex + 1}`)

const ROUND_WEEK = { WILD_CARD: 18, DIVISIONAL: 19, CONFERENCE: 20, SUPER_BOWL: 22 }
const ROUND_GAMES = { WILD_CARD: 6, DIVISIONAL: 4, CONFERENCE: 2, SUPER_BOWL: 1 }
const ORDER = Object.keys(ROUND_WEEK)

export const roundName = round => weekName(ROUND_WEEK[round])

export const gameWinner = g => (g?.final && g.homeScore !== g.awayScore ? (g.homeScore > g.awayScore ? g.home : g.away) : null)

export function playoffProgress(games = []) {
  const list = games ?? []
  const latestFinalIdx = ORDER.findLastIndex(round => list.some(g => g.round === round && gameWinner(g)))
  for (let i = Math.max(0, latestFinalIdx); i < ORDER.length; i++) {
    const round = ORDER[i]
    const posted = list.filter(g => g.round === round)
    const final = posted.filter(gameWinner).length
    if (final < ROUND_GAMES[round]) {
      return { round, name: roundName(round), posted: posted.length, final, total: ROUND_GAMES[round] }
    }
  }
  const superBowl = list.find(g => g.round === 'SUPER_BOWL' && gameWinner(g))
  return { round: null, champion: gameWinner(superBowl) }
}

export function playoffRoundText(games = [], past = false) {
  const list = games ?? []
  if (!list.length && past) return 'No playoff games recorded'
  const progress = playoffProgress(list)
  if (!progress.round) return `Season complete · ${progress.champion.displayName} won the Super Bowl`
  const label = progress.round === 'SUPER_BOWL' ? progress.name : `${progress.name} round`
  if (!progress.posted) return `${label} next · matchups not posted yet`
  return `${label} · ${progress.final} of ${progress.total} ${progress.total === 1 ? 'game' : 'games'} final`
}

export function playoffRun(picture, teamId, past = false) {
  const seed = picture?.conferences?.flatMap(c => c.seeds).find(r => r.team.teamId === teamId)
  const games = (picture?.playoffGames ?? []).filter(g => g.home.teamId === teamId || g.away.teamId === teamId)
    .sort((a, b) => ROUND_WEEK[a.round] - ROUND_WEEK[b.round])
  if (!seed && !games.length) return 'Missed the playoffs'
  const last = games.at(-1)
  if (!last) return past ? 'Made the playoffs' : seed?.seed === 1 ? 'First-round bye · Next: Divisional' : 'Next: Wild Card'
  const home = last.home.teamId === teamId
  const site = last.round === 'SUPER_BOWL' || home ? 'vs' : '@'
  const opponent = `${site} ${(home ? last.away : last.home).displayName}`
  const winner = gameWinner(last)
  if (!winner) return `Next: ${opponent}, ${roundName(last.round)}`
  const score = home ? `${last.homeScore}–${last.awayScore}` : `${last.awayScore}–${last.homeScore}`
  if (winner.teamId !== teamId) return `Lost in ${roundName(last.round)}, ${score} ${opponent}`
  return last.round === 'SUPER_BOWL' ? 'Champions' : `Won ${roundName(last.round)}, ${score} ${opponent}`
}
