import { expectExportParity } from './exportParity'
import { vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import PlayoffsPage from '../pages/PlayoffsPage'
import { clearLoadCache } from '../utils/useLoad'
import { aiText, toRows } from '../utils/exportTable'
import * as client from '../api/client'
import picture from './fixtures/playoffs/picture.json'
import odds from './fixtures/playoffs/odds.json'
import championship from './fixtures/playoffs/championship.json'

vi.mock('../api/client')
const { specs } = vi.hoisted(() => ({ specs: [] }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { specs.push(spec); return null } }))

const team = picture.conferences[0].seeds[0].team
let markers
beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  specs.length = 0
  markers = [{ team, playoffs: 'clinched', division: 'clinched', oneSeed: 'eliminated' }]
  client.getSeasons.mockResolvedValue([picture.season])
  client.getAvailableWeeks.mockResolvedValue([])
  client.getPlayoffClinch.mockImplementation(async () => ({ teams: markers }))
  client.getPlayoffPicture.mockResolvedValue(structuredClone(picture))
  client.getPlayoffOdds.mockResolvedValue(structuredClone(odds))
  client.getPlayoffChampionship.mockResolvedValue(structuredClone(championship))
})
const latestSpec = (route, conference) => {
  render(<MemoryRouter initialEntries={[route]}><PlayoffsPage /></MemoryRouter>)
  return () => specs.filter(s => s.name.includes(conference)).at(-1)
}

it.each(['/playoffs?tab=picture&view=table', '/playoffs?tab=probability'])('exports the clinch icons, status text and key shown on %s', async route => {
  const conference = picture.conferences[0].name
  const spec = latestSpec(route, conference)
  await waitFor(() => expect(spec()?.context?.length).toBeDefined())
  const rows = toRows(spec())
  const teamCol = rows[0].indexOf('Team')
  expect(rows[0][teamCol + 1]).toBe('Clinch status')
  const row = rows.find(r => r[teamCol] === team.displayName)
  expect(row[teamCol + 1]).toBe('Clinched division, Eliminated from the No. 1 seed')
  const teamSpec = spec().cols.find(col => col.label === 'Team')
  const specRow = spec().rows.findIndex(r => r.team.teamId === team.teamId)
  expect(teamSpec.badges(spec().rows[specRow], specRow).map(m => `${m.goal}:${m.state}`)).toEqual(['division:clinched', 'oneSeed:eliminated'])
  await expectExportParity({ surface: 'playoff-picture', container: document.body, spec: spec(), scope: document.querySelector(`section[aria-label="${route.includes('probability') ? conference + ' probability' : conference}"]`) })
  expect(aiText(spec(), 'http://x')).toMatch(/crown = division/)
})

it('omits the clinch column and key from a conference export with no markers', async () => {
  const other = picture.conferences[1].name
  const spec = latestSpec('/playoffs?tab=picture&view=table', other)
  await waitFor(() => expect(client.getPlayoffClinch).toHaveBeenCalled())
  await waitFor(() => expect(spec()).toBeDefined())
  await new Promise(r => setTimeout(r, 50))
  expect(toRows(spec())[0]).not.toContain('Clinch status')
  expect(spec().context.filter(block => block.kind === 'legend')).toEqual([])
})
