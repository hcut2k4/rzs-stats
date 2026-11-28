import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import WeeklyTab from '../components/WeeklyTab'
import OddsHistory, { NOTE } from '../components/playoffs/OddsHistory'
import EloPage, { ELO_HISTORY_EXPORT_NOTE } from '../pages/EloPage'
import QbPage, { QB_CAREER_HISTORY_NOTE, QB_SEASON_HISTORY_NOTE } from '../pages/QbPage'
import * as client from '../api/client'
import { clearLoadCache } from '../utils/useLoad'
import { expectExportParity, recordingCanvas } from './exportParity'
import { toRows, csvText, aiText, buildWorkbook } from '../utils/exportTable'
import { oddsHistoryPanel } from '../utils/chartImage'
import { layoutContext } from '../utils/tableImage'

vi.mock('../api/client')
const { specs } = vi.hoisted(() => ({ specs: new Map() }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { specs.set(spec.name, spec); return null } }))
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  LineChart: ({ children, data }) => <div data-chart={JSON.stringify(data)}>{children}</div>,
  Line: props => <i data-series={JSON.stringify(props)} />,
  XAxis: () => null, YAxis: props => <i data-axis={JSON.stringify(props)} />, CartesianGrid: () => null, Tooltip: () => null, ReferenceLine: () => null,
}))
const teams = [
  { teamId: 1, displayName: 'Buffalo Bills', abbrName: 'BUF', elo: 1600, rank: 1, primaryColor: '16711680' },
  { teamId: 2, displayName: 'Miami Dolphins', abbrName: 'MIA', elo: 1400, rank: 2, primaryColor: '255' },
]
const history = [0, 1].flatMap(season => [0, 1, 2].flatMap(week => teams.map(t => ({ teamId: t.teamId, season, week, endElo: 1500 + t.teamId * 20 + week * 13.456 }))))
const series = [
  { rosterId: '2', playerName: 'Caleb Williams', teamAbbr: 'MIA', ranks: [{ season: 0, week: 0, rank: 2, tanya: 7.1234 }, { season: 1, week: 0, rank: 1, tanya: 8.4567 }] },
  { rosterId: '1', playerName: 'Max White', teamAbbr: 'BUF', ranks: [{ season: 0, week: 0, rank: 1, tanya: 8 }, { season: 0, week: 1, rank: 2, tanya: 7 }, { season: 1, week: 0, rank: 2, tanya: 7.5 }] },
]
beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  specs.clear()
  client.getPublicEloConfig.mockResolvedValue(null)
  client.getEloHistory.mockResolvedValue(history)
  client.getEloRatings.mockResolvedValue(teams)
  client.getEloGames.mockResolvedValue([])
  client.getEloUpcoming.mockResolvedValue([])
  client.getSeasons.mockResolvedValue([1])
  client.getAvailableWeeks.mockResolvedValue([0, 1])
  client.getQbLeaderboard.mockResolvedValue([])
  client.getQbMovement.mockResolvedValue({ risers: [], fallers: [], series })
})

function chartScope(source) {
  const scope = source.cloneNode(true)
  return scope
}
const INTERACTION = { pattern: /Tap or click/, reason: 'On-page instructions about tapping or clicking teams are not information in an exported picture, so the exports omit them.' }
async function check(container, name, source = container, { surface, ignore }) {
  const spec = specs.get(name)
  expect(spec.image).toBeDefined()
  expect(spec.imageSpec).toBeUndefined()
  await expectExportParity({ surface, container, spec, ignore, scope: chartScope(source), rowless: 'Series values are drawn as chart lines and compared point by point with the on-screen chart data below.' })
  for (const col of spec.cols.filter(col => col.value)) expect(col.z).toBeTruthy()
  const ctx = recordingCanvas()
  const panel = await spec.image.draw(ctx, 900)
  panel.draw(ctx)
  const uiSeries = [...source.querySelectorAll('[data-series]')].map(el => JSON.parse(el.dataset.series))
  const paths = ctx.log.filter(call => call.type === 'stroke' && uiSeries.some(s => s.stroke === call.color))
  expect(paths).toHaveLength(uiSeries.length)
  uiSeries.forEach((s, i) => {
    expect(paths[i]).toMatchObject({ color: s.stroke, width: s.strokeWidth, alpha: s.strokeOpacity ?? 1, dash: s.strokeDasharray ? s.strokeDasharray.split(' ').map(Number) : [] })
  })
  const data = JSON.parse(source.querySelector('[data-chart]').dataset.chart)
  const axis = JSON.parse(source.querySelector('[data-axis]').dataset.axis)
  const affine = (pairs, label) => {
    const distinct = pairs.filter(([a]) => a !== pairs[0][0])
    if (!distinct.length) return 0
    const slope = (distinct[0][1] - pairs[0][1]) / (distinct[0][0] - pairs[0][0])
    for (const [a, b] of pairs) expect(b, label).toBeCloseTo(pairs[0][1] + slope * (a - pairs[0][0]), 3)
    return slope
  }
  uiSeries.forEach((s, i) => {
    const points = data.flatMap((row, index) => row[s.dataKey] == null ? [] : [{ index, value: row[s.dataKey] }])
    const drawn = paths[i].path.filter(p => p.op === 'move' || p.op === 'line' || p.op === 'curve')
    expect(drawn).toHaveLength(points.length)
    expect(affine(points.map((point, j) => [point.index, drawn[j].x]), `${name} x positions`)).toBeGreaterThanOrEqual(0)
    const slope = affine(points.map((point, j) => [(point.value - axis.domain[0]) / (axis.domain[1] - axis.domain[0] || 1), drawn[j].y]), `${name} y positions`)
    if (slope) expect(slope < 0).toBe(!axis.reversed)
  })
  const legends = spec.context.find(block => block.kind === 'legend').items
  const labels = [...source.querySelectorAll('button[aria-pressed]')].map(el => el.textContent)
  if (labels.length) expect(legends.map(item => item.label)).toEqual(labels)
  const legendCtx = recordingCanvas()
  layoutContext(legendCtx, spec.context, 900).above.draw(legendCtx)
  legends.forEach(item => expect(legendCtx.log.some(call => call.type === 'text' && call.text === item.label)).toBe(true))
  return { spec, paths, data }
}

it('exports weekly PyPAT chart colors, team order, instructions and focus fading without changing its matrix', async () => {
  client.getWeeklyTrends.mockResolvedValue([0, 1, 18].map(weekIndex => ({ weekIndex, standings: teams.slice().reverse().map(t => ({ ...t, pythagoreanPat: .34567 + t.teamId / 10 + weekIndex / 100 })) })))
  const { container } = render(<WeeklyTab season={1} />)
  await screen.findByRole('button', { name: 'BUF' })
  const { spec } = await check(container, 'Week by Week', container, { surface: 'weekly-trends', ignore: [INTERACTION] })
  expect(spec.context.some(c => c.text)).toBe(false)
  expect(spec.qualifier).toContain('cumulative PyPAT by week')
  expect(toRows(spec)[1]).toEqual(['Buffalo Bills', '0.44567', '0.45567', '0.62567'])
  fireEvent.click(screen.getByRole('button', { name: 'BUF' }))
  expect((await check(container, 'Week by Week', container, { surface: 'weekly-trends' })).paths.map(p => p.alpha)).toEqual([1, .12])
  expect(toRows(specs.get('Week by Week'))).toEqual(toRows(spec))
  fireEvent.mouseEnter(screen.getByRole('button', { name: 'MIA' }))
  expect((await check(container, 'Week by Week', container, { surface: 'weekly-trends' })).paths.map(p => p.width)).toEqual([3, 3])
  fireEvent.mouseLeave(screen.getByRole('button', { name: 'MIA' }))
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect((await check(container, 'Week by Week', container, { surface: 'weekly-trends' })).paths.map(p => p.alpha)).toEqual([1, 1])
})

it('exports Elo season boundaries, baseline, legend and highlighted teams across seasons', async () => {
  const { container } = render(<MemoryRouter initialEntries={['/elo?tab=history']}><EloPage /></MemoryRouter>)
  await screen.findByRole('button', { name: 'BUF' })
  const source = () => container.querySelector('[data-chart]').parentElement.parentElement
  const { spec } = await check(container, 'Elo History', source(), { surface: 'elo-history', ignore: [INTERACTION] })
  expect(spec.context[0].text).toBe(ELO_HISTORY_EXPORT_NOTE)
  expect(spec.context[0].text).toContain('Dotted lines mark season starts')
  expect(JSON.stringify(spec)).not.toMatch(/tap or click/i)
  expect(toRows(spec)[1][1]).toBe('1520')
  fireEvent.click(screen.getByRole('button', { name: 'MIA' }))
  expect((await check(container, 'Elo History', source(), { surface: 'elo-history' })).paths.map(p => p.alpha)).toEqual([.12, 1])
  const ctx = recordingCanvas()
  ;(await spec.image.draw(ctx, 900)).draw(ctx)
  expect(ctx.log.filter(p => p.type === 'stroke' && p.dash.join() === '3,3')).toHaveLength(2)
})

it.each(['Season', 'All-time'])('exports QB rank lines, sparse points, legend and exact %s explanation', async basis => {
  const { container } = render(<MemoryRouter><QbPage /></MemoryRouter>)
  await screen.findByText('No quarterbacks met the attempt minimum.')
  fireEvent.click(screen.getByRole('tab', { name: 'Movement' }))
  await screen.findByRole('button', { name: 'White' })
  if (basis === 'All-time') {
    fireEvent.click(screen.getByRole('button', { name: basis, exact: true }))
    await waitFor(() => expect(specs.get('QB rank history').api.params.basis).toBe('alltime'))
  }
  const source = () => screen.getByRole('heading', { name: 'Rank by week' }).parentElement
  const { spec, paths } = await check(container, 'QB rank history', source(), { surface: 'qb-history' })
  const note = basis === 'All-time' ? QB_CAREER_HISTORY_NOTE : QB_SEASON_HISTORY_NOTE
  expect(spec.context.find(c => c.kind === 'footnote').text).toBe(note)
  expect(aiText(spec)).toContain(note)
  expect(JSON.stringify(spec.context)).not.toMatch(/tap or click/i)
  expect(JSON.stringify(buildWorkbook(spec).Sheets.Notes)).toContain(note)
  expect(csvText(spec)).not.toContain(note)
  expect(paths[0].path[0].y).toBeLessThan(paths[0].path[1].y)
  expect(spec.context.find(c => c.kind === 'legend').items.map(i => i.label)).toEqual(['White', 'Williams'])
  fireEvent.click(screen.getByRole('button', { name: 'Williams' }))
  expect((await check(container, 'QB rank history', source(), { surface: 'qb-history' })).paths.map(p => p.alpha)).toEqual([.12, 1])
  expect(toRows(specs.get('QB rank history'))).toEqual(toRows(spec))
})

it('exports playoff chronology, full-name dash samples, snapshot note and selected goal while retaining sorted table data', async () => {
  const currentTeams = teams.map(team => ({ team, odds: { playoffs: .5 } }))
  client.getPlayoffOddsHistory.mockResolvedValue({ season: 1, snapshots: [null, 1, 0].map(week => ({ week, teams: teams.map(team => ({ team, playoffs: .45678 + team.teamId / 10 + (week ?? 2) / 100, division: .12345 * team.teamId })) })) })
  const { container } = render(<OddsHistory season={1} currentTeams={currentTeams} />)
  await screen.findByRole('table')
  const source = () => container
  const { spec } = await check(container, 'Probability over time', source(), { surface: 'odds-history' })
  expect(spec.context.find(c => c.kind === 'footnote').text).toBe(NOTE)
  expect(spec.notes).toEqual([NOTE])
  const legends = spec.context.find(c => c.kind === 'legend').items
  expect(legends.map(i => i.label)).toEqual(teams.map(t => t.displayName))
  const ctx = recordingCanvas()
  layoutContext(ctx, spec.context, 900).above.draw(ctx)
  legends.forEach(item => expect(ctx.log).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'stroke', color: item.color, dash: item.dash ? item.dash.split(' ').map(Number) : [] })])))
  const chartOnly = { ...spec, image: { draw: (ctx, width) => oddsHistoryPanel(ctx, width, spec.rows, teams.map((t, i) => ({ ...t, color: legends[i].color, dash: legends[i].dash })), week => week == null ? 'Final' : `Week ${week + 1}`) } }
  await expect(expectExportParity({ surface: 'odds-history', container, spec: chartOnly })).rejects.toThrow(/PNG missing tokens/)
  const before = toRows(spec)
  fireEvent.click(screen.getByRole('columnheader', { name: 'BUF' }))
  expect(toRows(specs.get('Probability over time'))).toEqual(before.slice(0, 1).concat(before.slice(1).reverse()))
  const sortedSpec = specs.get('Probability over time')
  await check(container, 'Probability over time', source(), { surface: 'odds-history' })
  const sortedCtx = recordingCanvas()
  ;(await sortedSpec.image.draw(sortedCtx, 900)).draw(sortedCtx)
  const tableWeeks = sortedCtx.log.filter(call => call.type === 'text' && call.y > 340 && /^(Week \d+|Final)$/.test(call.text)).map(call => call.text)
  expect(tableWeeks).toEqual([...container.querySelectorAll('tbody tr')].map(row => row.cells[0].textContent))
  const shades = [...container.querySelectorAll('tbody td')].map(cell => cell.style.backgroundColor).filter(Boolean)
  for (const color of shades) {
    const probe = document.createElement('span')
    expect(sortedCtx.log.some(call => { probe.style.backgroundColor = call.color; return call.type === 'rect' && probe.style.backgroundColor === color })).toBe(true)
  }
  fireEvent.change(screen.getByLabelText('History goal'), { target: { value: 'division' } })
  await check(container, 'Probability over time', source(), { surface: 'odds-history' })
  expect(specs.get('Probability over time').qualifier).toContain('Division')
  expect(toRows(specs.get('Probability over time'))[1][1]).toBe('0.12345')
  fireEvent.click(screen.getByLabelText('Buffalo Bills'))
  expect(specs.get('Probability over time').cols.map(c => c.label)).toEqual(['Week', 'MIA'])
  await check(container, 'Probability over time', source(), { surface: 'odds-history' })
})

it('offers no chart exports for empty weekly, Elo or QB histories', async () => {
  client.getWeeklyTrends.mockResolvedValue([])
  const weekly = render(<WeeklyTab season={1} />)
  await screen.findByText('No data available.')
  expect(specs.has('Week by Week')).toBe(false)
  weekly.unmount()
  client.getEloHistory.mockResolvedValue([])
  const elo = render(<MemoryRouter initialEntries={['/elo?tab=history']}><EloPage /></MemoryRouter>)
  await screen.findByText('No history available.')
  expect(specs.has('Elo History')).toBe(false)
  elo.unmount()
  client.getQbMovement.mockResolvedValue({ series: [], risers: [], fallers: [] })
  render(<MemoryRouter><QbPage /></MemoryRouter>)
  await screen.findByText('No quarterbacks met the attempt minimum.')
  fireEvent.click(screen.getByRole('tab', { name: 'Movement' }))
  await screen.findByText('No rank history for this selection yet.')
  expect(specs.has('QB rank history')).toBe(false)
})


it('exports the selection prompt without drawing a chart when all playoff teams are deselected', async () => {
  client.getPlayoffOddsHistory.mockResolvedValue({ season: 1, snapshots: [{ week: null, teams: [{ team: teams[0], playoffs: .8 }] }] })
  const { container } = render(<OddsHistory season={1} currentTeams={[{ team: teams[0], odds: { playoffs: .8 } }]} />)
  await screen.findByRole('table')
  fireEvent.click(screen.getByLabelText('Buffalo Bills'))
  const spec = specs.get('Probability over time')
  await expectExportParity({ surface: 'odds-history', container, spec, rowless: 'With no team selected the page shows only the selection prompt and no table rows.' })
  const ctx = recordingCanvas()
  const panel = await spec.image.draw(ctx, 900)
  panel.draw(ctx)
  expect(ctx.log).toEqual([])
  expect(spec.cols.map(c => c.label)).toEqual(['Week'])
})

it('offers no probability history export before the first saved snapshot', async () => {
  client.getPlayoffOddsHistory.mockResolvedValue({ season: 1, snapshots: [] })
  render(<OddsHistory season={1} currentTeams={[]} />)
  await screen.findByText('History starts building after the first sync of the season')
  expect(specs.has('Probability over time')).toBe(false)
})
