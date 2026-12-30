import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import RoadAhead from '../components/team/RoadAhead'
import { roadSpec } from '../components/team/specs'
import { scheduleTeams } from '../utils/schedule'
import { aiText, contextRows, csvText, toRows } from '../utils/exportTable'
import { expectExportParity, recordingCanvas, semanticExportScope } from './exportParity'

vi.mock('../components/ExportMenu', () => ({ default: () => null }))
vi.mock('recharts', async importOriginal => {
  const { cloneElement } = await import('react')
  return { ...await importOriginal(), ResponsiveContainer: ({ children }) => cloneElement(children, { width: 600, height: 384 }) }
})

const standing = (teamId, abbrName, played, left) => ({
  teamId, abbrName, cityName: 'City', displayName: abbrName, wins: 1, losses: 1, ties: 0, oppPyPatPrev: played, oppPyPatRemainingPrev: left,
})
const standings = [standing(1, 'RAA', 0.62, 0.53), standing(2, 'RBB', 0.45, 0.43), standing(3, 'RCC', 0.38, 0.56)]
const team = { teamId: 1, displayName: 'RAA', abbrName: 'RAA', wins: 1, losses: 1, ties: 0 }
const rows = [{ week: 2, home: false, opp: { teamId: 2, displayName: 'RBB', abbrName: 'RBB' }, oppElo: 1530, winProb: 0.46, game: { homeWinProbability: 0.54, awayWinProbability: 0.46 } }]
const sosLeft = { text: '53.0%', rank: '2nd hardest of 3', source: 'previous-season opponent quality' }
const build = (schedule = scheduleTeams(standings, 'Prev')) => roadSpec(team, 1, rows, sosLeft, schedule)
const show = spec => render(<MemoryRouter><RoadAhead rows={rows} projection={{ record: '1-2' }} sosLeft={sosLeft} spec={spec} teamHref={() => '/'} /></MemoryRouter>)
const logo = (container, abbr) => [...container.querySelectorAll(`g[data-team="${abbr}"] image`)].at(-1)
const line = 'City RAA (1-1): played 62.0% (1st hardest of 3), left 53.0% (2nd hardest of 3), 9.0 percentage points easier ahead.'

it('shows the schedule chart between the summary numbers and the games, with this team ringed', () => {
  const { container } = show(build())
  const sentence = screen.getByText(line)
  expect(screen.getByText('Projected record').compareDocumentPosition(sentence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(sentence.compareDocumentPosition(screen.getByText('Win probability')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(container).toHaveTextContent("Uses previous-season opponent quality, leaving out each opponent's games")
  expect(container.querySelectorAll('circle')).toHaveLength(1)
  expect(logo(container, 'RAA').getAttribute('width')).toBe('36')
  expect(logo(container, 'RBB').getAttribute('width')).toBe('22')
  expect(logo(container, 'RBB').parentElement.getAttribute('opacity')).toBe('0.45')
})

it('keeps the highlight on this team and offers each team’s figures on hover, including its own', () => {
  const { container } = show(build())
  const symbols = [...container.querySelectorAll('.recharts-scatter')[0].querySelectorAll('.recharts-scatter-symbol')]
  const tooltip = () => container.querySelector('.recharts-tooltip-wrapper').textContent
  fireEvent.click(symbols[0])
  expect(logo(container, 'RAA').getAttribute('width')).toBe('36')
  fireEvent.mouseEnter(symbols.at(-1))
  expect(tooltip()).toContain('City RAA')
  expect(container.querySelectorAll('circle')).toHaveLength(1)
})

it('leaves the chart out when this team has no schedule strength', () => {
  const spec = build(scheduleTeams([standing(1, 'RAA', null, 0.5), ...standings.slice(1)], 'Prev'))
  const { container } = show(spec)
  expect(container.querySelector('figure')).toBeNull()
  expect(spec.chart).toBeUndefined()
})

it('exports the whole section: games as the table, this team’s schedule figures in the notes', () => {
  const spec = build()
  const { container } = show(spec)
  expectExportParity({
    surface: 'team-road', container, spec, scope: semanticExportScope(container.querySelector('section'), t => [t.replace(/^@ /, '')]),
    ignore: [
      { pattern: 'Remaining schedule', reason: 'Section kicker.' },
      { pattern: /^(← Easier|Tougher( →)?|schedule( →)?|→|SoS Left|SoS Played)$/, reason: 'Chart axis labels, drawn on the image chart.' },
    ],
  })
  expect(toRows(spec)).toHaveLength(2)
  expect(csvText(spec)).not.toContain('percentage points')
  expect(contextRows(spec).flat()).toContain(line)
  expect(aiText(spec)).toContain(line)
})

it('draws the image in the page’s order: numbers, chart, then games', async () => {
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onerror()) } })
  const spec = build()
  const ctx = recordingCanvas()
  ctx.arc = vi.fn()
  let panel
  await act(async () => { panel = await spec.image.draw(ctx, 900); await panel.draw(ctx) })
  const texts = ctx.log.filter(c => c.type === 'text')
  const y = text => texts.find(t => t.text.startsWith(text)).y
  const order = ['Projected record', 'City RAA (1-1)', 'The hard part', 'SoS Played', 'Dashed lines', 'Week'].map(y)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(panel.height).toBeGreaterThan(y('Week'))
  // the game list is stretched to the chart's width, so its last column starts near the right edge
  expect(texts.find(t => t.text === 'Outlook').x).toBeGreaterThan(700)
  expect(ctx.arc).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 23, 0, Math.PI * 2)
  vi.unstubAllGlobals()
})
