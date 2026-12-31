import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'
import { expectExportParity, recordingCanvas, rowsScope, semanticExportScope } from './exportParity'
import { aiText, buildWorkbook, contextRows, csvText, toRows } from '../utils/exportTable'
import * as specs from '../components/team/specs'
import QbRoom from '../components/team/QbRoom'
import Fingerprint from '../components/team/Fingerprint'
import LeagueLandscape from '../components/team/LeagueLandscape'
import RoadAhead from '../components/team/RoadAhead'
import ScoreboardTruth from '../components/team/ScoreboardTruth'
import SeasonArc from '../components/team/SeasonArc'
import FranchiseHistory from '../components/team/FranchiseHistory'
import Rivalries from '../components/team/Rivalries'
import Masthead from '../components/team/Masthead'
import PlayoffOutlook from '../components/team/PlayoffOutlook'
import PlayoffDataTable from '../components/team/PlayoffDataTable'
import PlayoffPathPage from '../pages/PlayoffPathPage'
import { fingerprint, seasonArc } from '../utils/teamProfile'
import { FINGERPRINT_FOOTER, LANDSCAPE_FOOTER, FRANCHISE_NOTE, TRUTH_EXPLANATION, roadFooter } from '../utils/teamProfileCopy'
import pathFixture from './fixtures/playoffs/path-scenarios.json'
import oddsFixture from './fixtures/playoffs/odds.json'
import pictureFixture from './fixtures/playoffs/picture.json'
import leverageFixture from './fixtures/playoffs/leverage.json'
import championshipFixture from './fixtures/playoffs/championship.json'
import historyFixture from './fixtures/playoffs/odds-history.json'

const { captured, loads } = vi.hoisted(() => ({ captured: [], loads: new Map() }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { captured.push(spec); return null } }))
vi.mock('../utils/usePlayoffLoad', () => ({ usePlayoffLoad: key => ({ data: loads.get(key), loading: false, error: false }) }))
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
const team = { teamId: 1, displayName: 'Aces', abbrName: 'AAA', cityName: 'Alpha', conference: 'AFC', division: 'AFC East', wins: 1, losses: 1, ties: 0, gamesPlayed: 2, pointsFor: 50, pointsAgainst: 40 }
const opp = { teamId: 2, displayName: 'Bears', abbrName: 'BBB' }
const side = pointsPerDrive => ({ drives: 10, plays: 50, pointsPerDrive, pointsPerPlay: .4, yardsPerPlay: 5, seriesRate: .7, thirdDownRate: .4, redZoneTdRate: .6, giveawayRate: .1, sackRate: .06 })
const efficiency = [{ ...team, offense: side(2.12567), defense: side(1.87543) }, { ...opp, offense: side(1.87543), defense: side(2.12567) }]
const games = seasonArc([0, 1].map(week => ({ season: 1, week, gameId: week, home: true, opp, result: week ? 'L' : 'W', teamScore: week ? 20 : 30, oppScore: week ? 30 : 10, preElo: 1500 + week * 20, postElo: week ? 1499.1234 : 1520, eloChange: week ? -20.8766 : 20, winProb: .3456789, upset: week ? null : { label: 'Upset', won: true, alpha: .1 } })))
const show = element => render(<MemoryRouter>{element}</MemoryRouter>)
const textCell = (spec, row, label) => toRows(spec)[row + 1][spec.cols.findIndex(c => c.label === label)]
const noteCheck = (spec, text, data = false) => {
  expect(contextRows(spec).map(r => r[1]).join(' ')).toContain(text)
  expect(aiText(spec)).toContain(text)
  expect(JSON.stringify(buildWorkbook(spec).Sheets.Notes)).toContain(text)
  if (data) expect(csvText(spec)).toContain(text)
  else expect(csvText(spec)).not.toContain(text)
}
async function draw(spec) {
  const ctx = recordingCanvas()
  ctx.createLinearGradient = () => ({ addColorStop() {} })
  const panel = await spec.image.draw(ctx, spec.image.width ?? 900)
  await panel.draw(ctx)
  return ctx.log.filter(c => c.type === 'text').map(c => c.text).join(' ')
}
const sectionIgnore = [{ pattern: /^(Under center|Percentile vs the league|Points per drive|Remaining schedule|Wins vs expectation|Game by game|Every season|All-time head to head)$/, reason: 'Section kicker is navigation chrome, outside the exported data.' }]
const teamScope = container => semanticExportScope(container.querySelector('section'), text => {
  if (/^(?:vs|@) BBB$/.test(text)) return ['Bears']
  if (/^S\d+$/.test(text)) return [text.slice(1)]
  if (/^#\d+$/.test(text)) return [text.slice(1)]
  if (/^\d+–\d+$/.test(text)) return text.split('–')
  if (text.endsWith(' win probability')) return [text.replace(' win probability', '')]
  if (text.endsWith(' Elo')) return [text.replace(' Elo', '')]
  return [text]
}, { 'Pctl · Value': ['Percentile', 'Value'] })
async function summaryParity(container, spec, { surface, partial, rowless }) {
  const scope = teamScope(container)
  const opts = { ...(partial ? { partial } : {}), ...(rowless ? { rowless } : {}) }
  await expectExportParity({ surface, container, spec, scope, ignore: sectionIgnore, ...opts })
  const metric = { 'team-qbs': 'TANY/A', 'team-fingerprint': 'Value', 'team-road': 'Win probability', 'team-truth': 'Wins', 'team-arc': 'Elo Change', 'team-franchise': 'PyPAT', 'team-rivalries': 'Pts/G For–Against' }[surface]
  if (metric) {
    for (const rows of [[], spec.rows.slice(1)]) expect(() => expectExportParity({ surface, container, spec: { ...spec, rows }, scope, ignore: sectionIgnore, ...opts })).toThrow(/row/)
  }
  if (metric) expect(() => expectExportParity({ surface, container, spec: { ...spec, cols: spec.cols.filter(col => col.label !== metric) }, scope, ignore: sectionIgnore, ...opts })).toThrow(/row|header/)
  if (spec.context?.some(block => block.kind === 'footnote')) {
    const changed = { ...spec, context: spec.context.filter(block => block.kind !== 'footnote'), notes: [] }
    expect(() => expectExportParity({ surface, container, spec: changed, scope, ignore: sectionIgnore, ...opts })).toThrow(/context/)
  }
}
beforeEach(() => {
  captured.length = 0
  loads.clear()
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onerror?.()) } })
})
afterEach(() => vi.unstubAllGlobals())

it.each([true, false])('exports QB status and summary with qualified=%s', async qualified => {
  const rows = [{ rosterId: '1', playerName: 'Ace Passer', qualified, rank: qualified ? 1 : null, gamesPlayed: 2, passAtt: 40, tanya: 7.12345, anya: 6.12345, rushValue: .12345, passerRating: 99.9876, passYds: 300, passTd: 2, passInt: 1, rushYds: 10 }]
  const spec = specs.qbSpec(team, 1, rows, {}, rows)
  const { container } = show(<QbRoom rows={rows} league={rows} spec={spec} />)
  await summaryParity(container, spec, { surface: 'team-qbs' })
  if (!qualified) expect(() => expectExportParity({ surface: 'team-qbs', container, scope: teamScope(container), spec: { ...spec, cols: spec.cols.filter(c => c.label !== 'Status').map(c => ({ ...c, badges: undefined })) }, ignore: sectionIgnore })).toThrow(/Unqualified/)
  expect(textCell(spec, 0, 'Status')).toBe(qualified ? '' : 'Unqualified')
  expect(spec.rowMuted(rows[0])).toBe(!qualified)
  expect(spec.cols[0].badges(rows[0]).map(b => b.text)).toEqual(qualified ? [] : ['Unqualified'])
  expect(screen.queryByText('Unqualified') != null).toBe(!qualified)
  expect(textCell(spec, 0, 'TANY/A')).toBe('7.12345')
  expect(spec.cols.some(c => c.label === 'Qualified')).toBe(false)
})

it('exports fingerprint and landscape summaries, exact footers and raw rates', async () => {
  const groups = fingerprint(team, [team, { ...opp, gamesPlayed: 2, pointsFor: 40, pointsAgainst: 50 }], efficiency)
  const spec = specs.fingerprintSpec(team, 1, groups)
  const view = show(<Fingerprint groups={groups} spec={spec} />)
  await summaryParity(view.container, spec, { surface: 'team-fingerprint', rowless: 'Metric rows are meter bars without table semantics; each exported metric is matched against the section text below.' })
  for (const row of spec.rows) { expect(view.container).toHaveTextContent(row.label); expect(view.container).toHaveTextContent(row.text) }
  noteCheck(spec, FINGERPRINT_FOOTER)
  expect(textCell(spec, 1, 'Value')).toBe('2.12567')
  view.unmount()
  const landscape = specs.landscapeSpec(efficiency, 1, 1, team)
  const { container } = show(<LeagueLandscape rows={efficiency} teamId={1} season={1} team={team} />)
  await summaryParity(container, landscape, { surface: 'team-landscape', rowless: 'League landscape points are plotted in a chart; the section text below checks the readable values.' })
  await expectExportParity({ surface: 'team-landscape', container, spec: landscape, scope: container.querySelector('section'), rowless: 'League landscape points are plotted in a chart; the summary scope above checks the readable rows.', ignore: [{ pattern: 'Points per drive', reason: 'Section kicker identifies navigation context.' }] })
  noteCheck(landscape, LANDSCAPE_FOOTER)
  expect(textCell(landscape, 0, 'Offense')).toBe('2.12567')
})

it('exports Road Ahead summary tiles, schedule probabilities and caveat', async () => {
  const rows = [{ week: 2, home: false, opp, oppElo: 1530.1234, winProb: .456789, game: { homeWinProbability: .543211, awayWinProbability: .456789 } }]
  const sosLeft = { text: '45.7%', rank: '2nd hardest of 32' }
  const spec = specs.roadSpec(team, 1, rows, sosLeft)
  const { container } = show(<RoadAhead rows={rows} projection={{ record: '1-2' }} sosLeft={sosLeft} spec={spec} teamHref={() => '/'} />)
  await summaryParity(container, spec, { surface: 'team-road' })
  const withoutSos = { ...spec, context: spec.context.filter(block => !block.text?.startsWith('Remaining SoS:')), notes: [] }
  expect(() => expectExportParity({ surface: 'team-road', container, spec: withoutSos, scope: teamScope(container), ignore: sectionIgnore })).toThrow(/context/)
  for (const text of ['Projected record: 1-2', 'Favored in: 0 of 1', 'Remaining SoS: 45.7% · 2nd hardest of 32', roadFooter(team.displayName)]) noteCheck(spec, text)
  expect(textCell(spec, 0, 'Win probability')).toBe('0.456789')
  expect(spec.api.note).toContain('playoff games (week index 18 and up) are left out')
  expect(await draw(spec)).toContain('46%')
})

it.each([0, 1])('exports chart series for season %s with chart captions', async season => {
  const lanes = [{ key: 'actual', label: 'Actual wins', value: 1, tip: 'Actual' }, { key: 'pypat', label: 'PyPAT wins', value: 1.234567, tip: 'PyPAT' }, { key: 'elo', label: 'Elo wins', value: .6913578, tip: 'Elo' }]
  const truth = specs.truthSpec(team, season, lanes, games)
  const view = show(<ScoreboardTruth lanes={lanes} games={2} arc={games} spec={truth} />)
  await summaryParity(view.container, truth, { surface: 'team-truth', partial: 'The export also carries the per-game series rows that the page draws as chart lines.' })
  noteCheck(truth, TRUTH_EXPLANATION)
  expect(truth.rows.slice(3).map((r, i) => [textCell(truth, i + 3, 'Cumulative wins'), textCell(truth, i + 3, 'Cumulative Elo expected wins')])).toEqual(games.map(g => [String(g.cumWins), String(g.cumExpected)]))
  view.unmount()
  const arc = specs.arcSpec(team, season, games, season === 1)
  const { container } = show(<SeasonArc games={games} spec={arc} teamHref={() => '/'} />)
  await summaryParity(container, arc, { surface: 'team-arc', partial: 'The export also carries the per-game series rows that the page draws as chart lines.' })
  expect(textCell(arc, 1, 'Postgame Elo')).toBe('1499.1234')
  expect(textCell(arc, 0, 'Upset')).toBe('Upset win')
  noteCheck(arc, 'Elo through the season')
  expect(await draw(arc)).toContain('Upset win')
})

it('exports franchise weekly Elo with season boundaries and the season table', async () => {
  const points = [{ season: 0, week: 17, endElo: 1550.1234, change: 12.1234, rank: 1 }, { season: 1, week: 0, endElo: 1520.4567, change: -3.1234, rank: 2 }]
  const seasons = [{ season: 1, wins: 1, losses: 1, ties: 0, pythagoreanPat: .512345, winDiff: -.02469, finalElo: 1520.4567, finalRank: 2, peakElo: 1540, playoffs: null }]
  const spec = specs.franchiseSpec(team, seasons, points, 'The Aces have played two seasons.')
  const { container } = show(<FranchiseHistory points={points} seasons={seasons} allTime={spec.description} spec={spec} />)
  await summaryParity(container, spec, { surface: 'team-franchise', partial: 'The export also carries the weekly Elo series rows that the page draws as a chart.' })
  noteCheck(spec, FRANCHISE_NOTE)
  expect(spec.rows.slice(1).map((r, i) => textCell(spec, i + 1, 'Weekly Elo'))).toEqual(['1550.1234', '1520.4567'])
  expect(textCell(spec, 2, 'Weekly season')).toBe('104')
  expect(textCell(spec, 0, 'W-L')).toBe('1-1')
  expect(await draw(spec)).toContain('Peak 1550')
})

it('exports the displayed rivalry subset and raw per-game scoring', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ opp: { ...opp, teamId: i, displayName: `Opponent ${i}` }, games: 3, w: 2, l: 1, t: 0, diff: 10, pf: 100, pa: 90, last: games[0] }))
  const specFor = shown => specs.rivalrySpec(team, shown, { key: 'games', asc: false }, rows.length)
  const { container } = show(<Rivalries rows={rows} sorter={{ sort: { key: 'games', asc: false }, click() {} }} specFor={specFor} />)
  await summaryParity(container, captured.at(-1), { surface: 'team-rivalries' })
  expect(captured.at(-1).rows).toHaveLength(10)
  expect(textCell(captured.at(-1), 0, 'Pts/G For')).toBe('33.3333333333')
  expect(textCell(captured.at(-1), 0, 'Record')).toBe('2-1')
  fireEvent.click(screen.getByRole('button', { name: 'Show all 12 opponents' }))
  expect(captured.at(-1).rows).toHaveLength(12)
  await summaryParity(container, captured.at(-1), { surface: 'team-rivalries' })
})

it('exports masthead KPI numbers without rounding and retains ranks and summaries', async () => {
  const kpis = [{ label: 'PyPAT', value: '51.2%', rawValue: .5123456, rank: { rank: 2, of: 32 }, note: 'Neutral luck' }, { label: 'Record', value: '1-1' }]
  const { container } = show(<Masthead team={team} season={1} seasons={[0, 1]} kpis={kpis} />)
  const spec = captured.at(-1)
  await expectExportParity({ surface: 'team-profile', container, spec, scope: semanticExportScope(container.querySelector('dl')) })
  expect(textCell(spec, 0, 'Value')).toBe('0.5123456')
  expect(textCell(spec, 0, 'League rank')).toBe('2')
  expect(textCell(spec, 1, 'Value')).toBe('1-1')
  noteCheck(spec, 'PyPAT: 51.2% · 2nd of 32 · Neutral luck')
})

it.each([true, false])('exports outlook panel details and sorted data tables with next game=%s', async nextGame => {
  const odds = structuredClone(oddsFixture)
  if (!nextGame) odds.nextWeek = null
  const row = odds.conferences.flatMap(c => c.teams).find(r => r.team.teamId === 1)
  loads.set('playoffs-odds-2-madden', odds)
  loads.set('playoffs-picture-2-madden', nextGame ? pictureFixture : { conferences: [] })
  loads.set(`playoffs-leverage-2-madden-${odds.nextWeek}`, leverageFixture)
  const titles = structuredClone(championshipFixture)
  if (!nextGame) Object.assign(titles.teams.find(r => r.team.teamId === 1), {
    playoffs: 1, round2: 1, conferenceFinal: 0, final: 0, champion: 0,
    proven: ['playoffs', 'round2', 'conferenceFinal', 'final', 'champion'],
  })
  loads.set('playoffs-championship-2-madden', titles)
  loads.set('playoffs-clinch-2-madden', { teams: nextGame ? [{ team: row.team, playoffs: 'clinched' }] : [] })
  loads.set('playoffs-history-2', { ...historyFixture, snapshots: [15, 16].map((week, i) => ({ week, teams: [{ team: row.team, playoffs: [.4, .8][i] }] })) })
  const { container } = show(<PlayoffOutlook teamId={1} season={2} nextWeek={16} />)
  const panel = captured[0]
  expect(panel.image).toBeTruthy()
  await expectExportParity({ surface: 'team-outlook', container, spec: panel, scope: screen.getByText(panel.context[0].text).parentElement, rowless: 'Goal probabilities are drawn as a gauge and charts; the data tables below are checked with their own scope.', ignore: [{ pattern: /^If the season ended today:/, reason: 'The structured current seed/status column carries this position.' }] })
  expect(textCell(panel, 0, 'Clinch status')).toBe(nextGame ? 'Clinched playoffs' : '')
  noteCheck(panel, screen.getByText(panel.context[0].text).textContent)
  expect(panel.cols.some(c => ['Story', 'Momentum'].includes(c.label))).toBe(false)
  expect(textCell(panel, 0, 'Seed 1')).toBe(String(row.seedOdds[0]))
  for (const column of ['Seed 1', 'Out', 'Weekly jump', 'Current seed/status', 'Clinch status']) expect(textCell(panel, 1, column)).toBe('')
  expect(textCell(panel, 0, 'Out')).toBe(nextGame ? '0' : String(Number((1 - row.odds.playoffs).toPrecision(12))))
  noteCheck(panel, 'Biggest weekly jump: +40 pp · Week 17')
  const tables = container.querySelectorAll('table')
  for (const table of tables) {
    const label = table.getAttribute('aria-label')
    const spec = captured.findLast(s => label === 'Playoff outlook' ? s.name === panel.name && !s.image : label === 'Seed distribution data' ? s.name.endsWith('seed distribution') : s.name.endsWith('playoff probability history'))
    await expectExportParity({ surface: 'team-data-table', container, spec, scope: table })
  }
  const table = tables[0]
  fireEvent.click(within(table).getByRole('columnheader', { name: 'Current' }))
  const sorted = captured.findLast(s => s.name === panel.name && !s.image)
  expect(sorted.image).toBeUndefined()
  expect(sorted.rows.map(r => r.label)).toEqual([...table.querySelectorAll('tbody tr')].map(r => r.cells[0].textContent))
  const png = await draw(panel)
  expect(png).toContain('Biggest weekly jump: +40 pp')
  if (nextGame) {
    expect(textCell(panel, 0, 'Next game')).toContain(screen.getByText(/Next game ·/).textContent)
    expect(textCell(panel, 0, 'Game importance rank')).toBe('10')
  } else {
    expect(panel.cols.some(c => c.label === 'Next game')).toBe(false)
    const col = panel.cols.find(c => c.label === 'Current')
    expect(panel.rows.slice(3).map(r => col.text(r))).toEqual(['100%', '0%', '0%', '0%'])
    expect(panel.rows.slice(3).map((r, i) => textCell(panel, i + 3, 'Current'))).toEqual(['1', '0', '0', '0'])
    expect(png).toContain('100%')
    expect(png).toContain('0%')
  }
})

it('shows proven 100%/0% next-game chips, table cells and clinched story on screen, in exports and in PNG', async () => {
  const odds = structuredClone(oddsFixture)
  const row = odds.conferences.flatMap(c => c.teams).find(r => r.team.teamId === 1)
  const leverage = structuredClone(leverageFixture)
  const nextEntry = leverage.games.flatMap(g => g.teams).find(t => t.team.teamId === 1)
  nextEntry.ifWin = { playoffs: 1, division: 0, oneSeed: 0 }
  nextEntry.ifLoss = { playoffs: 1, division: 0, oneSeed: 0 }
  loads.set('playoffs-odds-2-madden', odds)
  loads.set('playoffs-picture-2-madden', pictureFixture)
  loads.set(`playoffs-leverage-2-madden-${odds.nextWeek}`, leverage)
  loads.set('playoffs-championship-2-madden', championshipFixture)
  loads.set('playoffs-clinch-2-madden', { teams: [{ team: row.team, playoffs: 'clinched', division: 'eliminated', oneSeed: 'eliminated' }] })
  loads.set('playoffs-history-2', { ...historyFixture, snapshots: [] })
  const view = show(<PlayoffOutlook teamId={1} season={2} nextWeek={16} />)
  expect(screen.getByText('Win → 100% ▲')).toBeInTheDocument()
  expect(screen.getByText('Lose → 100% ▼')).toBeInTheDocument()
  expect(screen.getByText(/clinched a playoff spot\./)).toHaveTextContent(/division winner|wild card/)
  expect(screen.queryByText(/a win over/)).not.toBeInTheDocument()
  const table = screen.getByRole('table', { name: 'Playoff outlook' })
  const body = within(table).getAllByRole('row').slice(1)
  expect([...body[0].cells].slice(1, 4).map(c => c.textContent)).toEqual(['100%', '100%', '100%'])
  expect([...body[1].cells].slice(1, 4).map(c => c.textContent)).toEqual(['0%', '0%', '0%'])
  const png = await draw(captured[0])
  expect(png).toContain('Win → 100% ▲')
  expect(png).toContain('Lose → 100% ▼')
  expect(png).toContain('clinched a playoff spot.')
  view.unmount()
  captured.length = 0
  loads.set('playoffs-clinch-2-madden', { teams: [{ team: row.team, playoffs: 'eliminated', division: 'eliminated', oneSeed: 'eliminated' }] })
  show(<PlayoffOutlook teamId={1} season={2} nextWeek={16} />)
  expect(screen.getByText('Win → 0% ▲')).toBeInTheDocument()
  expect(screen.getByText('Lose → 0% ▼')).toBeInTheDocument()
  const elimPng = await draw(captured[0])
  expect(elimPng).toContain('Win → 0% ▲')
  expect(elimPng).toContain('Lose → 0% ▼')
})

it.each(['both empty', 'risks empty', 'rooting empty', 'both populated'])('exports every Path table and meaningful empty state: %s', async state => {
  const data = structuredClone(pathFixture)
  const game = { away: team, home: opp, rootFor: 'away', swing: .1234567 }
  data.winOutRisks = state === 'both populated' || state === 'rooting empty' ? [game] : []
  data.rootThisWeek = state === 'both populated' || state === 'risks empty' ? [game] : []
  data.scenarios.goals.playoffs = { status: 'open', clinchedBy: [{ text: 'Bills win over the Jets' }, { text: 'Dolphins beat the Jets' }], eliminatedBy: [{ text: 'Bills lose to the Jets' }] }
  loads.set('playoffs-path-HOU-2-madden', data)
  const { container } = render(<MemoryRouter initialEntries={['/playoffs/HOU?season=2']}><Routes><Route path="/playoffs/:abbr" element={<PlayoffPathPage />} /></Routes></MemoryRouter>)
  const unique = new Map(captured.map(spec => [spec.name, spec]))
  for (const spec of unique.values()) {
    const title = spec.name.split(' — ')[1]
    const section = container.querySelector(`section[aria-label="${title}"]`)
    if (title === 'Final-week scenarios') {
      const lines = rowsScope([...section.querySelectorAll('li, .space-y-3 > p')], text => [text.replace(/:$/, '')])
      await expectExportParity({ surface: 'path-scenarios', container, scope: lines, spec })
      for (const heading of within(section).getAllByRole('heading', { level: 3 })) expect(spec.rows.map(r => `${r.text}:`)).toContain(heading.textContent)
      noteCheck(spec, data.scenarios.assumes)
      continue
    }
    const scope = section ?? screen.getByText('No games with a meaningful swing listed for winning out or rooting this week.').parentElement
    if (!section) await expectExportParity({ surface: 'path-empty-watch', container, scope, spec })
    else await expectExportParity({ surface: 'path-watch', container, scope, spec })
    if (!spec.rows.length) noteCheck(spec, state === 'both empty' ? 'No games with a meaningful swing listed for winning out or rooting this week.' : 'No games with a meaningful swing listed.')
    if (spec.rows.length && (title.includes('wrong') || title === 'Root for this week')) {
      expect(spec.cols[0].logos(game)).toEqual(['AAA', 'BBB'])
      expect(textCell(spec, 0, 'Swing')).toBe('12.34567')
    }
  }
  const winsTable = screen.getByRole('table', { name: /How many wins|Chances by final record/ })
  fireEvent.click(within(winsTable).getByRole('columnheader', { name: 'Final record' }))
  const sorted = captured.findLast(s => /How many wins|Chances by final record/.test(s.name))
  await expectExportParity({ surface: 'team-data-table', container, scope: winsTable, spec: sorted })
})

it('exports a sorted PlayoffDataTable as a table even when given a panel source', async () => {
  const spec = { name: 'Table', qualifier: 'Season 104', api: {}, rows: [{ n: 2 }, { n: 1 }], cols: [{ label: 'N', desc: 'Number.', text: r => String(r.n), value: r => r.n, z: '0' }], image: { draw() { throw new Error('Panel must not be exported') } } }
  const { container } = show(<PlayoffDataTable title="Sorted data" spec={spec} />)
  fireEvent.click(screen.getByRole('columnheader', { name: 'N' }))
  await expectExportParity({ surface: 'team-data-table', container, spec: captured.at(-1) })
  expect(captured.at(-1).image).toBeUndefined()
  expect(captured.at(-1).rows.map(r => r.n)).toEqual([2, 1])
})

it('keeps percentage and plain-number units distinct in Fingerprint and profile workbooks', () => {
  const fingerprint = specs.fingerprintSpec(team, 1, [{ title: 'Offense', rows: [{ label: 'Rate', text: '70.0%', value: .7 }, { label: 'Points', text: '2.13', value: 2.12567 }] }])
  const profile = specs.headerSpec(team, 1, [{ label: 'PyPAT', value: '70.0%', rawValue: .7 }, { label: 'Playoffs', value: '80%', rawValue: .8 }, { label: 'SoS', value: '60.0%', rawValue: .6 }, { label: 'Elo', value: '1520', rawValue: 1520 }])
  for (const [spec, column, percentRows, plainRow] of [[fingerprint, 'C', [2], 3], [profile, 'B', [2, 3, 4], 5]]) {
    const workbook = buildWorkbook(spec)
    const sheet = workbook.Sheets[workbook.SheetNames[0]]
    for (const row of percentRows) expect(sheet[`${column}${row}`].z).toBe('0.0%')
    expect(sheet[`${column}${plainRow}`].z).toBe('0.00')
    expect(aiText(spec)).toContain('values are fractions, 0.5 = 50%')
    expect(csvText(spec)).toContain('0.7')
  }
})
