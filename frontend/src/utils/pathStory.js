import { formatOdds, GOALS } from './playoffOdds'
import { hasTeam, onlyWay, opponentOf, ownGameLeft, ownResult } from './pathScenarios'
import { ordinal, recordText } from './teamProfile'

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const count = n => NUMBERS[n] ?? String(n)
const cap = text => text[0].toUpperCase() + text.slice(1)
const pct = p => formatOdds(p).replace('<', 'less than ').replace('>', 'more than ')
export const aPct = p => p < 0.005 ? 'less than a 1%' : p >= 0.995 ? 'better than a 99%' : `${/^(8|11%|18%)/.test(pct(p)) ? 'an' : 'a'} ${pct(p)}`
const whole = p => Math.round(p * 100)
const joinAnd = names => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
const the = team => `the ${team.displayName}`
const gamesText = n => n === 0.5 ? 'half a game' : n === 1 ? 'one game' : Number.isInteger(n) ? `${count(n)} games` : `${n} games`
const lead = (a, b) => ((a.wins - b.wins) + (b.losses - a.losses)) / 2
const rate = r => (r.wins + (r.ties ?? 0) / 2) / Math.max(1, r.wins + r.losses + (r.ties ?? 0))
const level = (a, b) => Math.abs(rate(a) - rate(b)) < 1e-9
const inPlay = p => p >= 0.02 && p <= 0.98
const all = n => n === 1 ? 'the last one' : n === 2 ? 'both' : `all ${count(n)}`
const winAll = n => n === 1 ? 'win their last game' : `win ${all(n)} games left`

// A goal is settled by the all-results proof, or in the final week by the no-ties proof.
export function goalStatus(data, value) {
  const marker = data.markers?.[value]
  if (marker === 'clinched' || marker === 'eliminated') return { state: marker === 'clinched' ? 'in' : 'out' }
  const scenario = data.scenarios?.goals?.[value]?.status
  return scenario === 'in' || scenario === 'out' ? { state: scenario, noTies: true } : { state: 'open' }
}
export const goalStates = data => Object.fromEntries(GOALS.map(g => [g.value, goalStatus(data, g.value)]))

export function standingOf(data, picture) {
  const conference = picture?.conferences?.find(c => [...c.seeds, ...c.hunt].some(r => r.team.teamId === data.team.teamId))
  if (!conference) return null
  const field = [...conference.seeds, ...conference.hunt]
  const row = field.find(r => r.team.teamId === data.team.teamId)
  const rivals = field.filter(r => r !== row && r.division === row.division)
  return { row, conference: conference.name, rank: row.seed ?? row.rank, inField: row.seed != null, top: conference.seeds[0], lastIn: conference.seeds.at(-1), hunt: conference.hunt,
    divisionLeader: field.find(r => r.division === row.division && r.divisionRank === 1), runnerUp: rivals.find(r => r.divisionRank === 2) }
}
export const standingLine = s => s && `${s.inField ? `No. ${s.rank}` : ordinal(s.rank)} in the ${s.conference} · ${ordinal(s.row.divisionRank)} in the ${s.row.division}`

const ceilingWins = data => data.wins + data.remainingGames
const rowAt = (data, wins) => data.winsNeeded.find(r => r.finalWins === wins)
const COMMON = 0.005
const commonRows = data => data.winsNeeded.filter(r => r.chance >= COMMON)
const rest = (data, row) => `${row.finalWins - data.wins}-${data.remainingGames - (row.finalWins - data.wins)}`

const divisionRoute = (data, states) => states.division.state === 'open' && data.current.playoffs >= 0.002 && data.current.division / data.current.playoffs >= 0.75
const chasingDivision = (data, s, states) => s != null && s.row.divisionRank !== 1 && states.division.state === 'open' && (divisionRoute(data, states) || (data.current.playoffs >= 0.95 || states.playoffs.state === 'in') && data.current.division >= 0.1)
const onlySeed = (row, rank) => (row?.playoffs ?? row?.markers?.playoffs) === 'clinched' && row.seeds?.length === 7 && row.seeds.every((mark, i) => (mark == null) === (i === rank - 1))
export const lockedSeed = (data, s) => s != null && onlySeed(data, s.rank) ? s.rank : null

const TIEBREAKS = { 'Won the head-to-head': 'their head-to-head result', 'Better division record': 'division record', 'Better record against common opponents': 'record against common opponents', 'Better conference record': 'conference record', 'Stronger strength of victory': "the strength of the teams they've beaten", 'Stronger strength of schedule': 'strength of schedule' }
function tiebreak(ahead, behind) {
  for (const reason of [...(ahead.reasons ?? []), ...(behind.reasons ?? [])]) {
    const match = /^(.+): (.+) ahead of (.+)\.$/.exec(reason)
    if (match && TIEBREAKS[match[1]] && match[2] === ahead.team.displayName && match[3].split(/, | and /).includes(behind.team.displayName)) return TIEBREAKS[match[1]]
  }
  return 'tiebreakers'
}
const isAhead = (row, other) => level(row, other) ? `level with ${the(other.team)} but ahead on ${tiebreak(row, other)}` : lead(row, other) > 0 ? `${gamesText(lead(row, other))} ahead of ${the(other.team)}` : `just ahead of ${the(other.team)}`
const isBehind = (row, other, prize = '') => level(row, other) ? `level with ${the(other.team)}${prize} but behind on ${tiebreak(other, row)}` : lead(other, row) > 0 ? `${gamesText(lead(other, row))} behind ${the(other.team)}${prize}` : `just behind ${the(other.team)}${prize}`

function position(data, s, states) {
  const record = recordText(data)
  if (!s) return `They're ${record}`
  const { row } = s
  if (row.divisionRank === 1) return states.division.state === 'in' ? `They're ${record} and hold the No. ${s.rank} seed in the ${s.conference}${s.rank === 1 && states.oneSeed.state === 'open' ? ' for now' : ''}` : `They're ${record} and lead the ${row.division}${s.runnerUp ? `, ${isAhead(row, s.runnerUp)}` : ''}`
  if (chasingDivision(data, s, states) && s.divisionLeader) return `They're ${record}, ${isBehind(row, s.divisionLeader)} in the ${row.division}`
  if (s.inField) {
    const place = s.rank === 7 ? `hold the last playoff spot in the ${s.conference}` : `sit No. ${s.rank} in the ${s.conference}`
    if (states.playoffs.state !== 'open' || !s.hunt.length) return `They're ${record} and ${place}`
    const chasers = s.hunt.filter(r => level(row, r))
    if (chasers.length) return `They're ${record} and ${place}, but only on ${chasers.length === 1 ? tiebreak(row, chasers[0]) : 'tiebreakers'} over ${joinAnd(chasers.slice(0, 3).map(r => the(r.team)))}`
    return `They're ${record} and ${place}, ${isAhead(row, s.hunt[0])}, the first team out`
  }
  const place = s.rank === 8 ? `the first team out in the ${s.conference}` : `${ordinal(s.rank)} in the ${s.conference}`
  return `They're ${record} and ${place}, ${isBehind(row, s.lastIn, ' for the last spot')}`
}

// The team they are chasing or holding off, when the two still play each other.
function rivalGame(data, s, states, games) {
  if (!s || data.remainingGames < 1 || data.remainingGames > 8) return null
  const division = states.division.state === 'open' && (chasingDivision(data, s, states) || s.row.divisionRank === 1 && data.current.division <= 0.98)
  const rival = division ? s.row.divisionRank === 1 ? s.runnerUp : s.divisionLeader : states.playoffs.state === 'open' && data.current.playoffs < 0.95 ? s.inField ? s.hunt[0] : s.lastIn : null
  if (!rival) return null
  const gap = Math.abs(lead(s.row, rival))
  const game = gap <= 2 && (games ?? []).filter(g => hasTeam(g, data.team) && hasTeam(g, rival.team)).sort((a, b) => a.week - b.week)[0]
  return game ? { rival: rival.team, gap, division, week: game.week, thisWeek: game.week === data.nextWeek } : null
}
const rivalLine = meeting => meeting && `They ${meeting.thisWeek ? `play ${the(meeting.rival)} this week` : `still play ${the(meeting.rival)} in Week ${meeting.week + 1}`}.`

function moved(data, previous, key) {
  const now = data.current[key]
  const from = (before, when) => before?.[key] != null && Math.abs(whole(now) - whole(before[key])) >= 10 && `, ${now > before[key] ? 'up' : 'down'} from ${pct(before[key])} ${when}`
  return from(previous, previous?.when) || ''
}

const favoredFinish = data => commonRows(data).find(r => r.finalWins > data.wins && r.finalWins < ceilingWins(data) && r.playoffs >= 0.5)

function finishes(data, key) {
  const n = data.remainingGames
  const top = data.winOut[key]
  const proven = key === 'playoffs' && data.winOut.controlsDestiny
  const oneLoss = key === 'playoffs' && !proven && data.current.playoffs < 0.35 && favoredFinish(data) || commonRows(data).find(r => r.finalWins === ceilingWins(data) - 1)
  const noun = { playoffs: 'getting in', division: 'winning the division', oneSeed: 'getting the No. 1 seed' }[key]
  const less = oneLoss && n > 1 && whole(oneLoss[key]) < whole(top)
  const slip = n === 2 ? 'Winning just one' : `Going ${rest(data, oneLoss ?? { finalWins: ceilingWins(data) - 1 })}`
  if (proven) return `If they ${winAll(n)}, they're in, no matter what anyone else does.${less ? ` ${slip} gives them ${aPct(oneLoss[key])} chance.` : ''}`
  if (top < 0.25) return `Even if they ${winAll(n)}, their chance of ${noun} is only ${pct(top)}.`.replace('only less', 'less')
  return `If they ${winAll(n)}, their chance of ${noun} is ${pct(top)}.${less ? ` ${slip} makes it ${pct(oneLoss[key])}.` : ''}`
}

// Leads with the easiest finish that makes them favorites, then the one that makes them safe.
function target(data) {
  const rows = commonRows(data)
  if (!rows.length) return null
  const going = row => `going ${rest(data, row)} the rest of the way`
  const even = rows.findIndex(r => whole(r.playoffs) >= 50)
  const safe = rows.findIndex(r => whole(r.playoffs) >= 85)
  if (safe === 0) return `Even ${going(rows[0])} (${rows[0].record}) would give them ${aPct(rows[0].playoffs)} chance.`
  if (even < 0) {
    const best = rows.at(-1)
    return best.playoffs < 0.25 ? `Even ${going(best)} (${best.record}) would give them only ${aPct(best.playoffs)} chance.`.replace('only less', 'less') : `${cap(going(best))} (${best.record}) would give them ${aPct(best.playoffs)} chance.`
  }
  const first = `${cap(going(rows[even]))} would put them at ${rows[even].record}, with ${aPct(rows[even].playoffs)} chance of getting in.`
  const next = safe > even ? ` At ${rows[safe].record}, that rises to ${pct(rows[safe].playoffs)}.` : even > 0 ? ` One win fewer makes it ${pct(rows[even - 1].playoffs)}.` : ''
  const reach = data.winsNeeded.filter(r => r.finalWins >= rows[even].finalWins).reduce((sum, r) => sum + r.chance, 0)
  return `${first}${next}${data.current.playoffs < 0.35 && reach < 0.35 ? ` The hard part is getting there: they reach ${rows[even].finalWins} wins only ${pct(reach)} of the time.` : ''}`
}

function cushion(data) {
  const row = commonRows(data).find(r => whole(r.playoffs) >= 90)
  if (!row || row.finalWins >= ceilingWins(data)) return null
  return row.finalWins === data.wins ? `Even if they lose out, their playoff chance is ${pct(row.playoffs)}.` : `Even going ${rest(data, row)} from here would give them ${aPct(row.playoffs)} playoff chance.`
}

const HOSTS = { 2: 7, 3: 6, 4: 5 }
const VISITORS = { 7: 2, 6: 3, 5: 4 }
function openingRound(s, picture, clinch) {
  const other = HOSTS[s.rank] ?? VISITORS[s.rank]
  const foe = picture.conferences.find(c => c.name === s.conference).seeds.find(r => r.seed === other)
  if (!foe) return null
  const known = onlySeed(clinch?.teams.find(t => t.team.teamId === foe.team.teamId), other)
  return `They open the playoffs ${HOSTS[s.rank] ? 'at home' : 'on the road'} against ${known ? `${the(foe.team)}, the No. ${other} seed` : `the No. ${other} seed, currently ${the(foe.team)}`}.`
}

function bigger(data, s, states, previous) {
  const { current, winOut, remainingGames: n } = data
  const lines = []
  const gains = key => n > 0 && current[key] < 0.9 && !data.scenarios && whole(winOut[key]) - whole(current[key]) >= 5
  if (states.division.state === 'open' && inPlay(current.division)) {
    lines.push(`Their chance of winning ${s ? `the ${s.row.division}` : 'the division'} is ${pct(current.division)}${moved(data, previous, 'division')}.`)
    if (gains('division')) lines.push(n > 6 ? `Winning out would make that ${pct(winOut.division)}.` : finishes(data, 'division'))
  }
  if (states.oneSeed.state === 'open' && current.oneSeed >= (lines.length ? 0.25 : 0.05)) {
    lines.push(`Their chance of the No. 1 seed and a first-round bye is ${pct(current.oneSeed)}${moved(data, previous, 'oneSeed')}.`)
    if (lines.length === 1 && gains('oneSeed')) lines.push(n > 6 ? `Winning out would make that ${pct(winOut.oneSeed)}.` : finishes(data, 'oneSeed'))
  }
  if (!lines.length) {
    const seed = data.ceiling.seedOdds.indexOf(Math.max(...data.ceiling.seedOdds))
    const chance = data.ceiling.seedOdds[seed]
    if (chance > 0) lines.push(s?.rank === seed + 1 ? chance >= 0.995 ? "They're all but locked into that seed." : `They have ${aPct(chance)} chance of ${s.row.divisionRank === 1 && states.division.state === 'open' ? `finishing as the No. ${s.rank} seed` : 'finishing right there'}.` : `Their most likely finish is the No. ${seed + 1} seed (${pct(chance)}).`)
  }
  return lines
}

const prize = (value, s) => value === 'division' ? `the ${s?.row.division ?? 'division'}` : 'the No. 1 seed'

// "a win and a Lions loss", for the only way to a goal when it is short enough to say in a headline.
function shortNeed(goal, data, games) {
  const needed = onlyWay(goal)
  if (!needed || needed.length > 2) return null
  const own = ownGameLeft(data, games)
  const mine = own && needed.some(c => c.gameId === own.gameId && c.winner === data.team.abbrName)
  const others = needed.filter(c => c.gameId !== own?.gameId)
  if (needed.length === 2 ? !mine : mine) return null
  const game = games?.find(g => g.gameId === others[0].gameId)
  if (!game) return null
  const [winner, loser] = game.home.abbrName === others[0].winner ? [game.home, game.away] : [game.away, game.home]
  const name = mine ? `${loser.displayName} loss` : `${winner.displayName} win`
  return `${mine ? 'a win and ' : ''}${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`
}

function secureTitle(data, s, states, own, games) {
  const { current } = data
  const division = s?.row.division ?? 'division'
  const goals = data.scenarios?.goals
  if (states.oneSeed.state === 'in') return 'The No. 1 seed is theirs'
  if (lockedSeed(data, s)) return `The No. ${s.rank} seed is theirs`
  const champs = states.division.state === 'in' ? `${division} champions` : "They're in"
  if (goals) {
    const open = ['division', 'oneSeed'].filter(v => states[v].state === 'open' && goals[v].clinchedBy.length)
    const sure = open.filter(v => ownResult(goals[v], data.team, own).winIsEnough)
    if (sure.length) return `One win from ${joinAnd(sure.map(v => prize(v, s)))}`
    const need = open.length && shortNeed(goals[open[0]], data, games)
    if (need) return `${cap(need)} would give them ${prize(open[0], s)}`
    if (open.length) return data.remainingGames === 0 ? `${champs}, and now they wait on ${prize(open[0], s)}` : `${champs}, and still alive for ${prize(open[0], s)}`
  }
  if (states.division.state === 'in') {
    const race = s?.rank === 1 ? 'holding off the field for the No. 1 seed' : current.oneSeed >= 0.05 ? 'chasing the No. 1 seed' : null
    return `${champs}${race && states.oneSeed.state === 'open' ? `, ${race}` : ''}`
  }
  if (states.division.state === 'open' && current.oneSeed >= 0.5) return "They're in, and favored to get the No. 1 seed"
  if (states.division.state === 'out') return 'In as a wild card'
  if (current.division >= 0.95) return `They're in, and the ${division} is nearly theirs`
  if (current.division < 0.1) return "They're in, most likely as a wild card"
  return s?.row.divisionRank === 1 ? `They're in, and leading the ${division}` : `They're in, and chasing the ${division}`
}

function finalTitle(data, own, games) {
  const goal = data.scenarios.goals.playoffs
  const { winIsEnough, lossIsFatal } = ownResult(goal, data.team, own)
  if (winIsEnough) return lossIsFatal ? "Win and they're in, lose and they're out" : "Win and they're in"
  const need = shortNeed(goal, data, games)
  if (need) return `They need ${need}`
  const needed = onlyWay(goal)
  if (needed) return `They need ${count(needed.length)} results to go their way`
  if (!own) return 'Done playing, and now they wait'
  if (lossIsFatal) return 'They have to win, and they need help'
  if (data.winOut.playoffs >= 0.9) return 'A win would almost certainly get them in'
  return data.winOut.playoffs >= 0.7 ? "A win should do it, but it's not a lock" : 'They need help, even with a win'
}

function openTitle(data, s, states, own, games, meeting) {
  const { current: { playoffs: p, division, oneSeed }, winOut, remainingGames: n, nextGame } = data
  const div = s?.row.division ?? 'division'
  const first = s?.row.divisionRank === 1
  const route = divisionRoute(data, states)
  if (data.scenarios && n <= 1) return finalTitle(data, own, games)
  const showdown = meeting?.thisWeek ? meeting : null
  const early = n > 6
  if (p >= 0.95) {
    if (oneSeed >= 0.25) {
      if (s?.rank !== 1) return s && oneSeed >= 0.25 ? `Chasing ${the(s.top.team)} for the No. 1 seed` : 'Playing for the No. 1 seed'
      return data.losses === 0 && data.wins >= 4 ? `Unbeaten and on top of the ${s.conference}` : `Out in front in the ${s.conference}`
    }
    if (showdown?.division && showdown.gap <= 0.5) return `First place in the ${div} is on the line this week`
    if (early) return first ? division >= 0.9 ? `In control of the ${div}` : `Leading the ${div}, with plenty left to play` : division >= 0.25 ? `Looking like a playoff team, and in the ${div} race` : 'Looking like a playoff team'
    if (first) return division >= 0.9 ? `In command of the ${div}` : `Nearly in, with the ${div} still to win`
    if (division >= 0.25) return `Nearly in, and chasing the ${div}`
    return 'Cruising toward a wild card'
  }
  if (showdown && showdown.gap <= 1) return showdown.division ? showdown.gap <= 0.5 ? `First place in the ${div} is on the line this week` : first ? `A chance to pull away from ${the(showdown.rival)}` : `A chance to catch ${the(showdown.rival)} this week` : `A big one with ${the(showdown.rival)} this week`
  if (!early) {
    const nextWin = commonRows(data).find(r => r.finalWins === data.wins + 1)
    if (p >= 0.35 && n > 1 && nextWin && whole(nextWin.playoffs) >= 95) return 'One more win should do it'
    if (winOut.controlsDestiny && n <= 3) return `Win ${all(n)} and they're in`
    if (winOut.controlsDestiny && p < 0.85) return s?.inField ? 'In a spot, and in control' : p < 0.35 ? "A long shot, but it's in their own hands" : "It's in their own hands"
  }
  if (p >= 0.65) {
    if (route && first) return `In the driver's seat in the ${div}`
    if (s && !s.inField) return 'Outside today, but favored to get in'
    if (n > 10 && data.losses >= data.wins) return `Favored to get in despite a ${recordText(data)} start`
    if (early) return n > 10 && first ? `Out in front early in the ${div}` : p >= 0.85 ? 'In strong shape' : 'In good shape, with plenty left to play'
    return p >= 0.85 ? 'Close to locking up a spot' : 'In good shape, with work left'
  }
  if (p >= 0.35) {
    if (route) return first ? `Holding on to the ${div}` : `Winning the ${div} is their best shot`
    if (s?.inField) return early ? 'In a spot, with plenty left to play' : 'Holding a spot, but barely'
    if (p >= 0.55) return 'Outside today, but slightly favored to get in'
    return s && level(s.row, s.lastIn) ? 'Level with the last team in, but on the outside' : 'Right on the edge'
  }
  if (s?.inField) return first ? `First in the ${div} today, but a tough road ahead` : 'In a spot today, but a tough road ahead'
  if (early) {
    if (p < 0.02) return winOut.playoffs < 0.25 ? `Even winning out would give them only ${aPct(winOut.playoffs)} chance`.replace('only less', 'less') : 'A steep climb from here'
    if (s && level(s.row, s.lastIn)) return 'Level with the last team in, but a tough road ahead'
    if (route) return `Winning the ${div} is their best shot`
    return p >= 0.1 ? 'They need to start stacking wins' : 'Plenty of ground to make up'
  }
  const gain = nextGame && nextGame.ifWin.playoffs >= 0.2 && nextGame.ifWin.playoffs / p
  if (gain >= 1.8 && gain <= 2.3) return 'A win this week would about double their chances'
  const enough = favoredFinish(data)
  if (enough) return `${cap(count(enough.finalWins - data.wins))} ${enough.finalWins - data.wins === 1 ? 'win' : 'wins'} would give them ${aPct(enough.playoffs)} chance`
  if (winOut.playoffs >= 0.25) return p < 0.1 ? `A long shot: winning ${all(n)} would make it ${pct(winOut.playoffs)}` : `Winning ${all(n)} would give them ${aPct(winOut.playoffs)} chance`
  if (winOut.playoffs >= COMMON) return `Even winning ${all(n)} leaves them at ${pct(winOut.playoffs)}`
  return 'Nearly out of the race'
}

export function pathStory(data, { picture, clinch, previous, games, spoiler } = {}) {
  const states = goalStates(data)
  const s = standingOf(data, picture)
  const own = ownGameLeft(data, games)
  const { current, remainingGames: n, winOut } = data
  // Anything drawn from the final-week scenarios holds only if no game left ends in a tie.
  const noTies = data.scenarios != null && GOALS.some(g => states[g.value].noTies || states.playoffs.state !== 'out' && states[g.value].state === 'open')
  const story = (title, ...lines) => ({ title, lines: lines.flat().filter(Boolean), states, standing: s, noTies: noTies || spoiler?.noTies === true })
  const record = recordText(data)

  if (states.playoffs.state === 'out') {
    if (n === 0) return story('Out of the playoffs', `They finished ${record} and missed the playoffs.`)
    return story('Out of the playoff race', `At ${record}, they can no longer make the playoffs.`, spoiler?.text)
  }
  if (data.simulations === 0 && data.ceiling.bestSeed != null) return story('They made the playoffs', `They finished ${record} and got the No. ${data.ceiling.bestSeed} seed.`)
  const meeting = rivalGame(data, s, states, games)
  if (states.playoffs.state === 'in') {
    const title = secureTitle(data, s, states, own, games)
    const start = n === 0 ? `They finished ${record}` : `They're ${record}`
    if (states.oneSeed.state === 'in') return story(title, `${start} and have clinched the top spot${s ? ` in the ${s.conference}` : ''}. That means home field and a first-round bye.`)
    if (lockedSeed(data, s)) return story(title, `${start} and have the ${s.conference}'s No. ${s.rank} seed locked up.`, openingRound(s, picture, clinch))
    return story(title, `${position(data, s, states)}.`.replace(/^They're [\d-]+/, start), states.division.state !== 'in' && 'A playoff spot is locked up.', bigger(data, s, states, previous), rivalLine(meeting))
  }
  const title = openTitle(data, s, states, own, games, meeting)
  const where = `${position(data, s, states)}.`.replace(/^They're ([\d-]+) and /, n === 0 ? 'They finished $1 and ' : '$&').replace(/^(They finished [\d-]+ and )(?=the |\d)/, '$1are ')
  const chance = `Their playoff chance is ${pct(current.playoffs)}${moved(data, previous, 'playoffs')}.`
  if (data.scenarios && n <= 1) {
    const { winIsEnough, lossIsFatal } = ownResult(data.scenarios.goals.playoffs, data.team, own)
    const loss = rowAt(data, data.wins)
    const game = own && the(opponentOf(own, data.team))
    const stakes = game && (winIsEnough && lossIsFatal ? `It all comes down to their ${own.home.teamId === data.team.teamId ? 'home' : 'road'} game against ${game}.`
      : winIsEnough ? `Beating ${game} settles it.${loss ? ` Lose, and their chance is ${pct(loss.playoffs)}.` : ''}`
      : lossIsFatal ? `Beating ${game} gets them to ${pct(winOut.playoffs)}. A loss ends it.`
      : `Beating ${game} gets them to ${pct(winOut.playoffs)}.${loss ? ` A loss leaves them at ${pct(loss.playoffs)}.` : ''}`)
    return story(title, where, chance, stakes)
  }
  if (whole(current.playoffs) >= 95) return story(title, where, n <= 6 && current.playoffs < 0.995 && cushion(data), bigger(data, s, states, previous), rivalLine(meeting))
  const route = divisionRoute(data, states) && (s && s.row.divisionRank !== 1 || current.playoffs < 0.9) && `${current.division / current.playoffs >= 0.95 ? 'Nearly every time' : 'Most of the time'} they get in, it's by winning the division.`
  const need = n > 6 ? target(data) : whole(current.playoffs) >= 85 && cushion(data) || finishes(data, 'playoffs')
  return story(title, where, chance, need, route, rivalLine(meeting))
}

// Rows past the point where nothing changes are folded into "or better" / "or worse", and rare records in between into a range.
export function finishRows(data, open) {
  const max = ceilingWins(data)
  const all = [...data.winsNeeded].reverse().map(r => ({ ...r, finish: r.record, from: rest(data, r), proven: r.finalWins === max && data.winOut.controlsDestiny ? { playoffs: true } : {} }))
  const common = all.filter(r => r.chance >= COMMON || r.finalWins === max)
  const keys = open.filter(k => common.some(r => r[k] >= 0.05) && common.some(r => r[k] < 0.995))
  const rare = r => r.chance < COMMON && r.finalWins !== max
  const high = r => keys.every(k => r[k] >= 0.995)
  const low = r => keys.every(k => r[k] < 0.005)
  const fold = (rows, label) => {
    if (rows.length < 2) return rows
    const chance = rows.reduce((sum, r) => sum + r.chance, 0)
    const share = k => chance ? rows.reduce((sum, r) => sum + r.chance * r[k], 0) / chance : rows[0][k]
    return [{ ...rows[0], ...Object.fromEntries(GOALS.map(g => [g.value, share(g.value)])), chance, proven: {}, finish: label(rows, 'record'), from: label(rows, 'from') }]
  }
  let top = 0, bottom = all.length
  while (top < all.length && high(all[top])) top++
  while (bottom > top && (low(all[bottom - 1]) || rare(all[bottom - 1]))) bottom--
  const middle = []
  for (const row of all.slice(top, bottom)) {
    if (rare(row) && middle.length && rare(middle.at(-1)[0])) middle.at(-1).push(row)
    else middle.push([row])
  }
  return { keys, rows: [
    ...fold(all.slice(0, top), (rows, k) => `${rows.at(-1)[k]} or better`),
    ...middle.flatMap(rows => fold(rows, (group, k) => `${group.at(-1)[k]} to ${group[0][k]}`)),
    ...fold(all.slice(bottom), (rows, k) => `${rows[0][k]} or worse`),
  ] }
}

export function seedRows(data, states) {
  const label = i => `No. ${i + 1} seed (${i === 0 ? 'first-round bye' : i < 4 ? 'division winner' : 'wild card'})`
  const all = data.ceiling.seedOdds.map((chance, i) => ({ finish: label(i), chance }))
  if (states.playoffs.state !== 'in') all.push({ finish: 'Miss the playoffs', chance: 1 - data.current.playoffs, miss: true })
  const rows = all.filter(r => r.chance >= COMMON)
  return { rows, trimmed: all.some(r => r.chance > 0 && r.chance < COMMON) }
}

export function gamesLeftLine(data, games) {
  const left = (games ?? []).filter(g => hasTeam(g, data.team))
  if (!left.length || left.length > 4) return null
  return `Games left, with their chance of winning each: ${joinAnd(left.map(g => {
    const home = g.home.teamId === data.team.teamId
    return `${home ? 'vs' : 'at'} the ${opponentOf(g, data.team).displayName} (${formatOdds(home ? g.homeWinProb : 1 - g.homeWinProb)})`
  }))}.`
}

// Results elsewhere that help if the team wins the rest of its own games.
export function helpfulGames(data) {
  const { winOut, remainingGames: n } = data
  if (data.scenarios || n < 2 || winOut.controlsDestiny || winOut.playoffs < 0.05 || winOut.playoffs >= 0.995) return null
  return { rows: data.winOutRisks, lead: `If they ${winAll(n)}, these results would help them make the playoffs.` }
}

// In the final week, only games that the proven conditions depend on are worth rooting for.
export function rootGames(data) {
  if (!data.scenarios) return data.rootThisWeek
  const goal = data.scenarios.goals[data.rootGoal ?? 'playoffs']
  if (goal.status !== 'open') return []
  const matter = new Set([...goal.clinchedBy, ...goal.eliminatedBy].flatMap(e => e.conditions ?? []).map(c => c.gameId))
  return matter.size ? data.rootThisWeek.filter(g => matter.has(g.gameId)) : data.rootThisWeek
}

export function spoilerLine(data, leverage, picture, rivalPath) {
  const game = leverage?.games?.find(g => g.gameId === data.nextGame?.gameId)
  const rival = game?.teams.find(t => t.team.teamId !== data.team.teamId)
  if (!rival) return null
  const fatal = GOALS.map(g => g.value).find(v => ownResult(rivalPath?.scenarios?.goals?.[v], rival.team, data.nextGame).lossIsFatal)
  if (fatal) return { noTies: true, text: `They can still play spoiler: beating the ${rival.team.displayName} this week would knock them out of ${{ playoffs: 'the playoffs', division: 'the division race', oneSeed: 'the race for the No. 1 seed' }[fatal]}.` }
  const now = picture?.conferences?.flatMap(c => [...c.seeds, ...c.hunt]).find(r => r.team.teamId === rival.team.teamId)?.odds ?? rival.current
  const drop = key => rival.ifWin[key] - rival.ifLoss[key]
  const key = drop('playoffs') >= 0.1 ? 'playoffs' : drop('division') >= drop('oneSeed') ? 'division' : 'oneSeed'
  if (drop(key) < 0.1 || now[key] - rival.ifLoss[key] < 0.05) return null
  return { text: `They can still play spoiler: beating the ${rival.team.displayName} this week would cut the ${rival.team.displayName}' ${{ playoffs: 'playoff chance', division: 'chance of winning their division', oneSeed: 'chance of the No. 1 seed' }[key]} from ${pct(now[key])} to ${pct(rival.ifLoss[key])}.` }
}
