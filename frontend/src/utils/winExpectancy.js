import { getWinExpectancy } from '../api/client'
import { useLoad } from './useLoad'

export function useWinExpectancy(season, stage) {
  return useLoad(season == null ? null : `pgwe-${season}-${stage}`, async () => {
    const { games } = await getWinExpectancy(season, stage)
    return { games, params: { season, stage } }
  })
}

export function countedGames(games) {
  const counted = games.filter(g => g.homeWinProbability != null)
  const missing = games.length - counted.length
  const note = missing ? `${missing} ${missing === 1 ? 'game was' : 'games were'} left out because the stats were incomplete.` : ''
  return { counted, missing, note }
}

export function seasonTotals(games, teams = []) {
  const coverage = countedGames(games)
  const totals = new Map()
  function entry(team) {
    const key = team.abbrName
    if (!totals.has(key)) totals.set(key, { team, games: 0, actual: 0, expected: 0 })
    return totals.get(key)
  }
  for (const g of coverage.counted) {
    const home = entry(g.homeTeam)
    const away = entry(g.awayTeam)
    const win = g.homeScore === g.awayScore ? 0.5 : Number(g.homeScore > g.awayScore)
    home.games++
    away.games++
    home.actual += win
    away.actual += 1 - win
    home.expected += g.homeWinProbability
    away.expected += 1 - g.homeWinProbability
  }
  teams.forEach(entry)
  const rows = [...totals.values()].map(r => ({ ...r, difference: r.actual - r.expected }))
    .sort((a, b) => b.difference - a.difference)
  return { ...coverage, rows }
}

export const percent = value => `${(value * 100).toFixed(1)}%`
export const delta = value => {
  const rounded = Number(value.toFixed(2))
  return (rounded > 0 ? '+' : '') + rounded.toFixed(2)
}
export const comparison = r => `(${r.actual.toFixed(1)} vs. ${r.expected.toFixed(2)})`

export function weeklyRows(games) {
  return games.map(g => {
    const tie = g.homeScore === g.awayScore
    const homeRight = g.homeScore >= g.awayScore
    const right = homeRight ? g.homeTeam : g.awayTeam
    const left = homeRight ? g.awayTeam : g.homeTeam
    const probability = homeRight ? g.homeWinProbability : 1 - g.homeWinProbability
    const strength = tie ? 0.5 : probability
    return {
      ...g, left, right, probability, strength, upset: strength < 0.5,
      winner: tie ? 'Tie' : right.abbrName,
      score: `${g.awayScore}-${g.homeScore}${tie ? ' Tie' : ''}`,
      matchup: `${g.awayTeam.abbrName} @ ${g.homeTeam.abbrName}`,
      color: tie ? '#cbd5e1' : `hsl(${22 + strength ** 2 * 122} 76% ${63 - strength * 13}%)`,
    }
  }).sort((a, b) => b.strength - a.strength)
}
