const codes = { h: 'home', a: 'away', t: 'tie' }
export function parsePicks(text, games) {
  const known = games && new Set(games.map(g => g.gameId))
  const picks = new Map()
  for (const part of (text ?? '').split(',')) {
    const match = /^(\d+)([hat])$/.exec(part)
    if (!match) continue
    const id = Number(match[1])
    if (Number.isSafeInteger(id) && (!known || known.has(id))) picks.set(id, codes[match[2]])
  }
  return [...picks].sort((a, b) => a[0] - b[0]).map(([gameId, result]) => ({ gameId, result }))
}
export const encodePicks = picks => [...picks].sort((a, b) => a.gameId - b.gameId).map(p => `${p.gameId}${p.result[0]}`).join(',')
export function pathScenario(data, games, results) {
  const link = picks => `/playoffs?${new URLSearchParams({ tab: 'whatif', v: '1', season: data.season, picks: encodePicks(picks) })}`
  if (results) return link(results.flatMap(c => {
    const game = games.find(g => g.gameId === c.gameId)
    return game ? [{ gameId: c.gameId, result: game.home.abbrName === c.winner ? 'home' : 'away' }] : []
  }))
  const picks = new Map([...data.winOutRisks, ...data.rootThisWeek].map(g => [g.gameId, g.rootFor]))
  for (const g of games) {
    if (g.home.teamId === data.team.teamId) picks.set(g.gameId, 'home')
    else if (g.away.teamId === data.team.teamId) picks.set(g.gameId, 'away')
  }
  return link([...picks].map(([gameId, result]) => ({ gameId, result })))
}
