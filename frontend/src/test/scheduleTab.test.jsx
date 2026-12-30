import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import StandingsPage from '../pages/StandingsPage'
import * as client from '../api/client'
import { clearLoadCache } from '../utils/useLoad'
import { CORNERS, changeText, cornerFor, scheduleScale, scheduleTeams, soFarText } from '../utils/schedule'
import { toRows, csvText, aiText, contextRows } from '../utils/exportTable'
import { expectExportParity, recordingCanvas } from './exportParity'

vi.mock('../api/client')
const { specs, chartSize } = vi.hoisted(() => ({ specs: new Map(), chartSize: { width: 800 } }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { specs.set(spec.name, spec); return null } }))
vi.mock('recharts', async importOriginal => {
  const { cloneElement, useEffect } = await import('react')
  const ResponsiveContainer = ({ children, onResize }) => {
    useEffect(() => { onResize?.(chartSize.width, 600) }, [])
    return cloneElement(children, { width: chartSize.width, height: 600 })
  }
  return { ...await importOriginal(), ResponsiveContainer }
})

const team = (teamId, abbrName, played, left, extra = {}) => ({
  teamId, abbrName, cityName: 'City', displayName: abbrName, wins: 4, losses: 2, ties: 0, gamesPlayed: 6,
  winPct: 0.667, pointsFor: 100, pointsAgainst: 90, pythagoreanPat: 0.55, winDiff: 0,
  oppPyPatPrev: played, oppPyPatRemainingPrev: left, oppPyPatTotalPrev: 0.5,
  oppPyPatCurr: played == null ? null : 1 - played, oppPyPatRemainingCurr: left == null ? null : 1 - left, oppPyPatTotalCurr: 0.5,
  ...extra,
})

// AAA: hard part ahead. BBB: hard all season. CCC: easy all season. DDD: hard part over.
const rows = [team(1, 'AAA', 0.3844, 0.5547), team(2, 'BBB', 0.62, 0.53), team(3, 'CCC', 0.45, 0.43), team(4, 'DDD', 0.7, 0.47)]

beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  specs.clear()
  chartSize.width = 800
  client.getSeasons.mockResolvedValue([2, 3])
  client.getAvailableWeeks.mockResolvedValue([0, 5])
  client.getStandings.mockResolvedValue(rows)
})

const show = (url = '/standings?tab=sos') => render(<MemoryRouter initialEntries={[url]}><StandingsPage /></MemoryRouter>)
const ready = () => screen.findByRole('heading', { name: 'Who has the toughest road ahead?' })
const logos = (container, abbr) => [...container.querySelectorAll(`g[data-team="${abbr}"] image`)]
const centre = (container, abbr) => {
  const image = logos(container, abbr)[0]
  return { x: Number(image.getAttribute('x')) + image.getAttribute('width') / 2, y: Number(image.getAttribute('y')) + image.getAttribute('height') / 2 }
}
const spec = () => specs.get('Strength of Schedule')

describe('schedule rules', () => {
  it('counts exactly 50% as tougher on each measure, using unrounded values', () => {
    const label = (x, y) => cornerFor(x, y).label
    expect(label(0.4999, 0.5)).toBe('The hard part is still ahead')
    expect(label(0.5, 0.5)).toBe('No easy road all season')
    expect(label(0.4999, 0.4999)).toBe('Smooth sailing all season')
    expect(label(0.5, 0.4999)).toBe('The hard part is over')
  })

  it('words the change in percentage points', () => {
    expect(changeText(0.1703)).toBe('17.0 percentage points tougher ahead')
    expect(changeText(-0.02)).toBe('2.0 percentage points easier ahead')
    expect(changeText(0.0001)).toBe('under 0.1 percentage points tougher ahead')
    expect(changeText(0.5 - 0.5)).toBe('no change ahead')
  })

  it('says on team pages how the schedule so far compares with what is left', () => {
    const text = change => soFarText({ x: 0.475, playedRankText: '23rd hardest of 32', change })
    expect(text(0.097)).toBe("Schedule so far: 47.5% (23rd hardest of 32), 9.7 points easier than what's left.")
    expect(text(-0.02)).toBe("Schedule so far: 47.5% (23rd hardest of 32), 2.0 points tougher than what's left.")
    expect(text(0)).toBe("Schedule so far: 47.5% (23rd hardest of 32), the same as what's left.")
  })

  it.each([[[0.5]], [[0.49, 0.51]], [[0.3844, 0.7021]], [[0.2, 0.76]], [[0, 1]]])('keeps a centred, readable axis with a 50%% tick for %j', values => {
    const { domain, ticks } = scheduleScale(values)
    expect((domain[0] + domain[1]) / 2).toBeCloseTo(0.5)
    expect(domain[1] - domain[0]).toBeGreaterThanOrEqual(0.1 - 1e-9)
    expect(ticks).toContain(0.5)
    expect(ticks.length).toBeLessThanOrEqual(11)
    for (const value of values) expect(value > domain[0] && value < domain[1]).toBe(true)
    for (const tick of ticks) expect(tick >= domain[0] - 1e-9 && tick <= domain[1] + 1e-9).toBe(true)
  })

  it('ranks every team that has a measure, shares ties and keeps a true zero', () => {
    const teams = scheduleTeams([team(1, 'AAA', 0.6, 0), team(2, 'BBB', 0.6, 0.5), team(3, 'CCC', 0.9, null)], 'Prev')
    expect(teams.map(t => t.abbr)).toEqual(['BBB', 'AAA'])
    expect(teams.map(t => t.playedRankText)).toEqual(['2nd hardest of 3', '2nd hardest of 3'])
    expect(teams.map(t => t.leftRankText)).toEqual(['1st hardest of 2', '2nd hardest of 2'])
    expect(teams[1].y).toBe(0)
  })

  it('draws the exported corner colors from the light theme tokens', () => {
    const root = readFileSync('src/index.css', 'utf8').match(/:root\s*\{([^}]+)\}/)[1]
    for (const corner of CORNERS) expect(root).toContain(`--corner-${corner.tone}: ${corner.rgb};`)
  })
})

describe('Strength of Schedule tab', () => {
  it('plots harder schedules so far to the right and harder schedules left higher up', async () => {
    const { container } = show()
    await ready()
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Strength of Schedule')
    const [a, b, c] = ['AAA', 'BBB', 'CCC'].map(abbr => centre(container, abbr))
    expect(b.x).toBeGreaterThan(c.x)
    expect(c.x).toBeGreaterThan(a.x)
    expect(a.y).toBeLessThan(b.y)
    expect(b.y).toBeLessThan(c.y)
    const lines = [...container.querySelectorAll('.recharts-reference-line-line')]
    const grid = container.querySelector('.recharts-cartesian-grid-horizontal line')
    const middle = (Number(grid.getAttribute('x1')) + Number(grid.getAttribute('x2'))) / 2
    expect(Number(lines[0].getAttribute('x1'))).toBeCloseTo(middle)
    for (const corner of CORNERS) expect(container).toHaveTextContent(corner.lines.join(''))
  })

  it('picks a team by clicking its logo and clears it on a second click', async () => {
    const { container } = show()
    await ready()
    fireEvent.click(logos(container, 'BBB')[0])
    expect(screen.getByText('City BBB (4-2): played 62.0% (2nd hardest of 4), left 53.0% (2nd hardest of 4), 9.0 percentage points easier ahead.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View team →' })).toHaveAttribute('href', '/teams/BBB')
    expect(container.querySelectorAll('circle')).toHaveLength(1)
    fireEvent.click(logos(container, 'BBB')[0])
    expect(screen.queryByRole('link', { name: 'View team →' })).not.toBeInTheDocument()
  })

  it('leaves out the tooltip for the picked team, whose figures are already above the chart', async () => {
    const { container } = show()
    await ready()
    const symbol = abbr => logos(container, abbr)[0].closest('.recharts-scatter-symbol')
    const tooltip = () => container.querySelector('.recharts-tooltip-wrapper').textContent
    fireEvent.mouseEnter(symbol('BBB'))
    fireEvent.click(logos(container, 'BBB')[0])
    expect(tooltip()).toBe('')
    fireEvent.mouseEnter(symbol('CCC'))
    expect(tooltip()).toContain('City CCC')
  })

  it('shows fewer ticks across a phone-width chart, still including 50%', async () => {
    const ticks = container => [...container.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick-value')].map(t => t.textContent)
    const wide = show()
    await ready()
    const all = ticks(wide.container)
    wide.unmount()
    clearLoadCache()
    chartSize.width = 300
    const narrow = show()
    await ready()
    await waitFor(() => expect(ticks(narrow.container).length).toBeLessThan(all.length))
    expect(ticks(narrow.container)).toContain('50%')
    expect(logos(narrow.container, 'AAA')[0].getAttribute('width')).toBe('22')
  })

  it('rings the picked logo in front of the others and fades the rest', async () => {
    const { container } = show()
    await ready()
    fireEvent.click(logos(container, 'AAA')[0])
    const order = [...container.querySelectorAll('g[data-team]')].map(g => [g.dataset.team, g.getAttribute('opacity')])
    expect(order.at(-1)).toEqual(['AAA', '1'])
    expect(order).toContainEqual(['BBB', '0.45'])
  })

  it('brings the logo under the pointer to the front without letting the copy take the pointer', async () => {
    const { container } = show()
    await ready()
    fireEvent.mouseEnter(logos(container, 'CCC')[0].closest('.recharts-scatter-symbol'))
    expect(logos(container, 'CCC')).toHaveLength(2)
    expect(logos(container, 'CCC')[1].parentElement.style.pointerEvents).toBe('none')
    expect(screen.getByText('easier ahead', { exact: false })).toBeInTheDocument()
  })

  it('shares the opponent strength choice with the table and resets it for another season', async () => {
    const { container } = show()
    await ready()
    expect(screen.getByRole('button', { name: 'Last season' })).toHaveAttribute('aria-pressed', 'true')
    const before = centre(container, 'DDD')
    fireEvent.click(screen.getByRole('button', { name: 'This season' }))
    expect(centre(container, 'DDD').x).toBeLessThan(before.x)
    expect(container).toHaveTextContent("Dashed lines mark an average opponent (50%). Based on this season's results.")
    fireEvent.click(screen.getByRole('tab', { name: 'Standings' }))
    expect(screen.getByRole('button', { name: 'This season' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('tab', { name: /Strength of Schedule/ }))
    fireEvent.change(screen.getByLabelText('Season'), { target: { value: '2' } })
    await screen.findByText('Season 105 is finished, so there is no schedule left to compare.')
    fireEvent.change(screen.getByLabelText('Season'), { target: { value: '3' } })
    await ready()
    expect(screen.getByRole('button', { name: 'Last season' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('uses this season from Week 10', async () => {
    client.getAvailableWeeks.mockResolvedValue([9])
    show()
    await ready()
    await waitFor(() => expect(screen.getByRole('button', { name: 'This season' })).toHaveAttribute('aria-pressed', 'true'))
  })

  it.each([
    ['no games have been played', rows.map(r => ({ ...r, gamesPlayed: 0 })), 'The chart appears once teams have played their first games.'],
    ['nothing can be rated while games remain', [team(1, 'AAA', null, null)], 'There is no remaining schedule to compare.'],
    ['only the other source has ratings', [team(1, 'AAA', null, null, { oppPyPatCurr: 0.5, oppPyPatRemainingCurr: 0.5 })], "Ratings from last season's results are not available."],
  ])('explains an empty chart when %s', async (_, data, message) => {
    client.getStandings.mockResolvedValue(data)
    show()
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Who has the toughest road ahead?' })).not.toBeInTheDocument()
  })

  it.each(['Prev', 'Curr'])('exports every plotted team with the same figures, using %s ratings', async prefix => {
    client.getStandings.mockResolvedValue([...rows, team(5, 'EEE', 0.55, null)])
    const { container } = show()
    await ready()
    if (prefix === 'Curr') fireEvent.click(screen.getByRole('button', { name: 'This season' }))
    fireEvent.click(logos(container, 'AAA')[0])
    const omitted = '1 team is left out because a schedule strength is missing.'
    expect(screen.getByText(omitted)).toBeInTheDocument()
    await expectExportParity({ surface: 'schedule-strength', container, spec: spec(), scope: container.querySelector('figure').parentElement, rowless: 'Teams are plotted as logos; each plotted team and its figures are compared with the export rows below.' })
    const teams = scheduleTeams([...rows, team(5, 'EEE', 0.55, null)], prefix)
    const exported = toRows(spec()).slice(1)
    expect(exported.map(r => r[0]).sort()).toEqual([...new Set([...container.querySelectorAll('g[data-team]')].map(g => `City ${g.dataset.team}`))].sort())
    for (const t of teams) {
      const row = exported.find(r => r[0] === t.name)
      expect([row[0], row[1], row[3], row[5], row[7]]).toEqual([t.name, '4-2', String(t.playedRank), String(t.leftRank), t.corner.label])
      expect(Number(row[2])).toBeCloseTo(t.x)
      expect(Number(row[4])).toBeCloseTo(t.y)
      expect(Number(row[6])).toBeCloseTo(t.change * 100)
    }
    const picked = teams.find(t => t.id === 1)
    expect(spec().context.map(c => c.text).join(' ')).toContain(`City AAA (4-2): played ${(picked.x * 100).toFixed(1)}%`)
    expect(contextRows(spec()).flat()).toContain(omitted)
    expect(aiText(spec())).toContain(omitted)
    expect(csvText(spec())).not.toContain(omitted)
    expect(spec().api).toMatchObject({ path: '/standings', params: { season: 3 } })
  })

  it('draws the image like the screen, with harder remaining schedules higher and the picked team ringed', async () => {
    vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onload()) } })
    // Logos are cached for the whole file, so these need abbreviations no earlier test has loaded.
    client.getStandings.mockResolvedValue(rows.map(r => ({ ...r, abbrName: `P${r.abbrName}` })))
    const { container } = show()
    await ready()
    fireEvent.click(logos(container, 'PAAA')[0])
    const ctx = recordingCanvas()
    ctx.arc = vi.fn()
    let panel
    await act(async () => { panel = await spec().image.draw(ctx, 900); await panel.draw(ctx) })
    const drawn = ctx.log.filter(c => c.type === 'logo').map(c => ({ x: c.args[1] + c.args[3] / 2, y: c.args[2] + c.args[4] / 2, size: c.args[3] }))
    const order = spec().rows.map(r => r.abbr).filter(a => a !== 'PAAA').concat('PAAA')
    const at = abbr => drawn[order.indexOf(`P${abbr}`)]
    expect(at('AAA').y).toBeLessThan(at('BBB').y)
    expect(at('BBB').y).toBeLessThan(at('CCC').y)
    expect(at('DDD').x).toBeGreaterThan(at('AAA').x)
    expect(drawn.map(d => d.size)).toEqual([36, 36, 36, 36])
    expect(ctx.arc).toHaveBeenCalledWith(at('AAA').x, at('AAA').y, 23, 0, Math.PI * 2)
    const texts = ctx.log.filter(c => c.type === 'text')
    const corner = label => texts.find(t => t.text === label)
    expect(corner('is still ahead').x).toBeLessThan(corner('No easy road').x)
    expect(corner('is still ahead').y).toBeLessThan(corner('Smooth sailing').y)
    expect(texts.map(t => t.text)).toEqual(expect.arrayContaining(['SoS Played', 'SoS Left', '← Easier schedule', 'Tougher schedule →', '50%']))
    expect(ctx.log.filter(c => c.type === 'rect' && String(c.color).endsWith('/ 0.1)'))).toHaveLength(4)
    expect(panel.height).toBe(670)
    vi.unstubAllGlobals()
  })
})
