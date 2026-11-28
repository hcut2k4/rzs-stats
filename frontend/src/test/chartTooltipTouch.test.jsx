import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import WeeklyTab from '../components/WeeklyTab'
import EloPage from '../pages/EloPage'
import * as client from '../api/client'
import { clearLoadCache } from '../utils/useLoad'

vi.mock('../api/client')
const { tooltipProps } = vi.hoisted(() => ({ tooltipProps: [] }))
vi.mock('../components/ExportMenu', () => ({ default: () => null }))
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  LineChart: ({ children }) => <div>{children}</div>,
  Line: () => null, XAxis: () => null, YAxis: () => null, CartesianGrid: () => null, ReferenceLine: () => null,
  Tooltip: props => { tooltipProps.push(props); return null },
}))

const teams = [
  { teamId: 1, displayName: 'Buffalo Bills', abbrName: 'BUF', elo: 1600, rank: 1, primaryColor: '16711680' },
  { teamId: 2, displayName: 'Miami Dolphins', abbrName: 'MIA', elo: 1400, rank: 2, primaryColor: '255' },
]

beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  tooltipProps.length = 0
  vi.stubGlobal('matchMedia', vi.fn(query => ({ matches: query.includes('coarse'), addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  client.getPublicEloConfig.mockResolvedValue(null)
  client.getEloHistory.mockResolvedValue([0, 1].flatMap(week => teams.map(t => ({ teamId: t.teamId, season: 0, week, endElo: 1500 + week }))))
  client.getEloRatings.mockResolvedValue(teams)
  client.getEloGames.mockResolvedValue([])
  client.getEloUpcoming.mockResolvedValue([])
  client.getWeeklyTrends.mockResolvedValue([0, 1].map(weekIndex => ({ weekIndex, standings: teams.map(t => ({ ...t, pythagoreanPat: .5 })) })))
})
afterEach(() => vi.unstubAllGlobals())

it('leaves chart tooltips on the default trigger on touch devices so a tap outside closes them and dragging scrubs', async () => {
  render(<WeeklyTab season={1} />)
  await screen.findByRole('button', { name: 'BUF' })
  render(<MemoryRouter initialEntries={['/elo?tab=history']}><EloPage /></MemoryRouter>)
  await screen.findAllByRole('button', { name: 'BUF' })
  expect(tooltipProps.length).toBeGreaterThanOrEqual(2)
  for (const props of tooltipProps) expect(props.trigger ?? 'hover').toBe('hover')
})
