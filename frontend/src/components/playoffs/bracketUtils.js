import { weekName } from '../../utils/playoffRounds'

export const BRACKET_ROUNDS = [
  ['WILD_CARD', 18], ['DIVISIONAL', 19], ['CONFERENCE', 20], ['SUPER_BOWL', 22],
].map(([key, week]) => ({ key, label: weekName(week) }))

const id = row => row?.team?.teamId
const placeholder = label => ({ type: 'placeholder', label })
const teamSlot = row => row ? { ...row, type: 'team', seedSource: row.seedSource ?? 'engine' } : placeholder('TBD')
const winner = match => match.final && Number.isFinite(match.homeScore) && Number.isFinite(match.awayScore) && match.homeScore !== match.awayScore ? (match.homeScore > match.awayScore ? match.home : match.away) : null
const winnerSlot = match => winner(match) ?? { type: 'matchup', label: [match.home, match.away].every(s => s.team) ? `Winner of ${match.home.team.abbrName}/${match.away.team.abbrName}` : 'TBD', matchup: match }
const matchup = (round, home, away, game) => {
  const final = Boolean(game?.final && Number.isFinite(game.homeScore) && Number.isFinite(game.awayScore))
  return { round, home, away, final, homeScore: final ? game.homeScore : null, awayScore: final ? game.awayScore : null }
}
const possibleWinners = match => winner(match) ? [winner(match)] : [match.home, match.away]

export function buildBracket(seeds = [], playoffGames = [], conference) {
  const bySeed = n => teamSlot(seeds.find(r => r.seed === n))
  const slotFor = team => teamSlot(seeds.find(r => id(r) === team.teamId) ?? { team })
  const actual = round => playoffGames.filter(g => g.round === round && (round === 'SUPER_BOWL' || g.conference === conference)).map(g => matchup(round, slotFor(g.home), slotFor(g.away), g))
  const wcActual = actual('WILD_CARD')
  const used = new Set(wcActual.flatMap(m => [id(m.home), id(m.away)]))
  const hosts = seeds.filter(r => r.seed >= 2 && r.seed <= 4 && !used.has(id(r))).sort((a, b) => a.seed - b.seed)
  const visitors = seeds.filter(r => r.seed >= 5 && !used.has(id(r))).sort((a, b) => b.seed - a.seed)
  const wildCard = [...wcActual, ...hosts.map((row, i) => matchup('WILD_CARD', teamSlot(row), teamSlot(visitors[i])))].sort((a, b) => (a.home.seed ?? 9) - (b.home.seed ?? 9))
  while (wildCard.length < 3) wildCard.push(matchup('WILD_CARD', placeholder('TBD'), placeholder('TBD')))
  const divActual = actual('DIVISIONAL')
  const confActual = actual('CONFERENCE')[0]
  const combinations = wildCard.reduce((all, m) => all.flatMap(rows => possibleWinners(m).map(r => [...rows, r])), [[]])
  const possibilities = combinations.flatMap(rows => {
    const sorted = [...rows].sort((a, b) => a.seed - b.seed)
    const matches = [matchup('DIVISIONAL', bySeed(1), sorted[2]), matchup('DIVISIONAL', sorted[0], sorted[1])]
    for (const actual of divActual) {
      const index = actual.home.seed === 1 || actual.away.seed === 1 ? 0 : 1
      if (id(matches[index].home) !== id(actual.home) || id(matches[index].away) !== id(actual.away)) return []
      matches[index] = actual
    }
    return possibleWinners(matches[0]).flatMap(first => possibleWinners(matches[1]).flatMap(second => {
      const finalists = [first, second].sort((a, b) => a.seed - b.seed)
      if (confActual && (id(finalists[0]) !== id(confActual.home) || id(finalists[1]) !== id(confActual.away))) return []
      return [{ rows: sorted, winners: [first, second] }]
    }))
  })
  const sorted = possibilities.map(p => p.rows)
  const determined = index => {
    const first = sorted[0]?.[index]
    return first?.type === 'team' && sorted.every(rows => id(rows[index]) === id(first)) ? first : null
  }
  const divisional = [matchup('DIVISIONAL', bySeed(1), determined(2) ?? placeholder('TBD · lowest remaining seed')), matchup('DIVISIONAL', determined(0) ?? placeholder('TBD · highest remaining winner'), determined(1) ?? placeholder('TBD · other Wild Card winner'))]
  for (const m of divActual) {
    const index = m.home.seed === 1 || m.away.seed === 1 ? 0 : 1
    divisional[index] = m
  }
  const confSlots = divisional.map(winnerSlot)
  if (possibilities.length && possibilities.every(p => p.winners[0].seed > p.winners[1].seed)) confSlots.reverse()
  else if (confSlots.every(s => s.type === 'team')) confSlots.sort((a, b) => a.seed - b.seed)
  const championship = actual('CONFERENCE')[0] ?? matchup('CONFERENCE', ...confSlots)
  const superBowl = actual('SUPER_BOWL')[0] ?? matchup('SUPER_BOWL', conference === 'AFC' ? winnerSlot(championship) : placeholder('AFC champion'), conference === 'NFC' ? winnerSlot(championship) : placeholder('NFC champion'))
  return { conference, bye: bySeed(1), rounds: [wildCard, divisional, [championship]], superBowl }
}

export function buildBrackets(conferences, playoffGames = [], scenario = false) {
  const models = conferences.map(c => buildBracket(scenario ? c.scenarioSeeds ?? c.seeds ?? [] : c.seeds, scenario ? [] : playoffGames, c.name))
  const final = !scenario && playoffGames.find(g => g.round === 'SUPER_BOWL')
  const seeds = conferences.flatMap(c => scenario ? c.scenarioSeeds ?? c.seeds ?? [] : c.seeds)
  const slot = team => teamSlot(seeds.find(r => id(r) === team.teamId) ?? { team })
  const champion = name => {
    const model = models.find(m => m.conference === name)
    const result = model && winnerSlot(model.rounds[2][0])
    return result && result.label !== 'TBD' ? result : { ...result, ...placeholder(`${name} champion`) }
  }
  const superBowl = final ? matchup('SUPER_BOWL', slot(final.home), slot(final.away), final) : matchup('SUPER_BOWL', champion('AFC'), champion('NFC'))
  return models.map(m => ({ ...m, superBowl }))
}

export function seedChanges(baselineSeeds = [], scenarioSeeds = []) {
  const changes = {}
  for (const row of [...baselineSeeds, ...scenarioSeeds]) {
    const before = baselineSeeds.find(r => id(r) === id(row))?.seed
    const after = scenarioSeeds.find(r => id(r) === id(row))?.seed
    const marks = []
    if (before == null && after != null) marks.push('NEW')
    else if (after == null) marks.push('OUT')
    else if (before !== after) marks.push(`${after < before ? '↑' : '↓'} from #${before}`)
    if (after === 1 && before !== 1) marks.push('+BYE')
    if (before === 1 && after !== 1) marks.push('−BYE')
    if (marks.length) changes[id(row)] = marks
  }
  return changes
}
