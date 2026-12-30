import { INFERRED_LEGEND } from '../components/playoffs/Bracket'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PlayoffsPage from '../pages/PlayoffsPage'
import App from '../App'
import * as client from '../api/client'
import * as exports from '../utils/exportTable'
import { clearLoadCache } from '../utils/useLoad'

import pictureFixture from './fixtures/playoffs/picture.json'

vi.mock('../api/client')

const response = (extra = {}) => ({ ...structuredClone(pictureFixture), ...extra })
function Where() {
  return <div data-testid="where">{useLocation().search}</div>
}
const show = (url = '/playoffs') => render(<MemoryRouter initialEntries={[`${url}${url.includes('?') ? '&' : '?'}view=table`]}><PlayoffsPage /><Where /></MemoryRouter>)
const afc = () => within(screen.getByRole('region', { name: 'AFC' }))
beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  client.getSeasons.mockResolvedValue([0, 1])
  client.getPlayoffPicture.mockImplementation((season, rules) => Promise.resolve(response({ season, rules })))
})

describe('Playoff picture', () => {
  it('renders seven seeds and the hunt in each conference with team profile links', async () => {
    show()
    await screen.findByText('If the season ended today · Season 104 after Week 16')
    for (const name of ['AFC', 'NFC']) {
      const conference = within(screen.getByRole('region', { name }))
      for (const { seed, team } of pictureFixture.conferences.find(c => c.name === name).seeds) {
        const link = conference.getByRole('link', { name: team.displayName })
        expect(link).toHaveAttribute('href', `/teams/${team.abbrName}?season=104`)
        expect(within(link.closest('tr')).getAllByRole('cell')[0]).toHaveTextContent(String(seed))
      }
      expect(conference.getAllByText('Division leader')).toHaveLength(4)
      expect(conference.getAllByText('Wild card')).toHaveLength(3)
      expect(conference.getByRole('columnheader', { name: 'Outside the field' })).toBeInTheDocument()
      expect(conference.getByRole('link', { name: pictureFixture.conferences.find(c => c.name === name).hunt[0].team.displayName })).toBeInTheDocument()
    }
    expect(screen.getByRole('tab', { name: 'Picture', selected: true })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('tab=picture')
  })

  it('lists proven-eliminated teams as Eliminated, below the teams still in the hunt', async () => {
    const [first, ...rest] = pictureFixture.conferences.find(c => c.name === 'AFC').hunt
    client.getPlayoffClinch.mockResolvedValue({ teams: [{ team: first.team, playoffs: 'eliminated' }] })
    show()
    const header = await screen.findByRole('columnheader', { name: 'Eliminated' })
    const rows = within(header.closest('tbody')).getAllByRole('row')
    const last = rows.at(-1)
    expect(rows.at(-2)).toContainElement(header)
    expect(within(last).getByRole('link')).toHaveTextContent(first.team.displayName)
    expect(within(last).getAllByRole('cell')[3]).toHaveTextContent('Eliminated')
    expect(within(header.closest('tbody')).getByRole('columnheader', { name: 'In the hunt' })).toBeInTheDocument()
    expect(rest.length).toBeGreaterThan(0)
  })

  it('labels unseeded teams Outside the field while clinch is loading or failed, then switches once loaded', async () => {
    const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
    const [first] = pictureFixture.conferences.find(c => c.name === 'AFC').hunt
    let resolveClinch
    client.getPlayoffClinch.mockReturnValue(new Promise(resolve => { resolveClinch = resolve }))
    show()
    const table = await screen.findByRole('table', { name: 'AFC playoff picture' })
    expect(within(table).getByRole('columnheader', { name: 'Outside the field' })).toBeInTheDocument()
    expect(within(table).queryByText('In the hunt')).not.toBeInTheDocument()
    expect(within(table).getByText('Position')).toHaveAccessibleDescription(expect.stringContaining('outside the field'))
    await userEvent.click(afc().getByRole('button', { name: 'CSV' }))
    expect(exports.toRows(csv.mock.lastCall[0])[8][5]).toBe('Outside the field')
    expect(csv.mock.lastCall[0].cols.find(c => c.label === 'Position').desc).toContain('outside the field')
    await act(async () => resolveClinch({ teams: [{ team: first.team, playoffs: 'eliminated' }] }))
    expect(within(table).getByRole('columnheader', { name: 'In the hunt' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Eliminated' })).toBeInTheDocument()
    expect(within(table).queryByText('Outside the field')).not.toBeInTheDocument()
    csv.mockRestore()
  })

  it('ignores old rules parameters and hides the comparison UI', async () => {
    show('/playoffs?rules=nfl')
    await screen.findByRole('region', { name: 'AFC' })
    expect(client.getPlayoffPicture).toHaveBeenCalledWith(1, 'madden')
    expect(screen.queryByRole('group', { name: 'Tiebreak rules' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Real NFL|Why different rules/)).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).not.toHaveTextContent('rules=')
  })

  it('shows plain-English tiebreak reasons in a compact tooltip', async () => {
    const data = response()
    for (const c of data.conferences) for (const row of [...c.seeds, ...c.hunt]) row.reasons = []
    data.conferences[0].seeds[4].reasons = ['Philadelphia and Detroit won the tiebreak.', 'Washington missed the field.']
    client.getPlayoffPicture.mockResolvedValue(data)
    show()
    const icons = await screen.findAllByLabelText(`Tiebreak for ${data.conferences[0].seeds[4].team.displayName}`)
    for (const icon of icons) expect(icon).toHaveAccessibleDescription('Philadelphia and Detroit won the tiebreak. Washington missed the field.')
    expect(screen.queryByText('Tiebreak details')).not.toBeInTheDocument()
  })

  it('shows an empty state when no regular-season game has been completed', async () => {
    client.getPlayoffPicture.mockResolvedValue(response({ throughWeek: null, nextWeek: 0 }))
    show()
    expect(await screen.findByText(/No playoff picture yet/)).toBeInTheDocument()
    expect(screen.getByText(/No games played yet/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('labels a completed regular season', async () => {
    client.getPlayoffPicture.mockResolvedValue(response({ throughWeek: 17, nextWeek: null }))
    show()
    expect(await screen.findByText('If the season ended today · Season 105 after Week 18 · Regular season complete')).toBeInTheDocument()
  })

  it('offers every export format for each conference with the displayed rows and response parameters', async () => {
    const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
    show()
    await screen.findByRole('region', { name: 'AFC' })
    for (const name of ['AFC', 'NFC']) {
      const conference = within(screen.getByRole('region', { name }))
      for (const format of ['XLSX', 'CSV', 'PNG', 'AI']) expect(conference.getByRole('button', { name: format })).toBeInTheDocument()
      await userEvent.click(conference.getByRole('button', { name: 'CSV' }))
      const spec = csv.mock.lastCall[0]
      expect(spec.rows).toHaveLength(16)
      expect(spec.api).toMatchObject({ path: '/playoffs/picture', params: { season: 1, rules: 'madden' } })
      expect(spec.cols.every(col => col.desc)).toBe(true)
      const hunt = pictureFixture.conferences.find(c => c.name === name).hunt[0]
      expect(exports.toRows(spec)[8]).toEqual(['', '8', hunt.team.displayName, '', `${hunt.wins}-${hunt.losses}`, 'Outside the field', hunt.reasons.join(' '), String(hunt.odds.playoffs)])
    }
    csv.mockRestore()
  })

  it('renders whole-percent odds only when the response includes odds', async () => {
    const data = response()
    for (const row of [...data.conferences[1].seeds, ...data.conferences[1].hunt]) delete row.odds
    data.conferences[0].seeds[0].odds = { playoffs: 0.645, division: 0.31, oneSeed: 0.03 }
    client.getPlayoffPicture.mockResolvedValue(data)
    show()
    await screen.findByRole('region', { name: 'AFC' })
    const row = afc().getByRole('link', { name: data.conferences[0].seeds[0].team.displayName }).closest('tr')
    expect(within(row).getByText('65%')).toBeInTheDocument()
    expect(afc().getByRole('columnheader', { name: /^Playoff probability/ })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'NFC' })).queryByRole('columnheader', { name: /^Playoff probability/ })).not.toBeInTheDocument()
  })

  it('ignores a late response for a season the user has left', async () => {
    let finish
    client.getPlayoffPicture.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    show('/playoffs?season=0')
    await waitFor(() => expect(client.getPlayoffPicture).toHaveBeenCalledWith(0, 'madden'))
    await userEvent.selectOptions(screen.getByLabelText('Season'), '1')
    await screen.findByRole('region', { name: 'AFC' })
    await act(async () => finish(response({ throughWeek: 0 })))
    expect(screen.getByText(/after Week 16/)).toBeInTheDocument()
    expect(screen.queryByText(/after Week 1$/)).not.toBeInTheDocument()
  })

  it('loads a selected season from the URL and refetches on season changes', async () => {
    show('/playoffs?tab=picture&rules=nfl&season=0')
    await screen.findByText(/Season 103 after Week 16/)
    expect(client.getPlayoffPicture).toHaveBeenCalledWith(0, 'madden')
    await userEvent.selectOptions(screen.getByLabelText('Season'), '1')
    await screen.findByText(/Season 104 after Week 16/)
    expect(client.getPlayoffPicture).toHaveBeenLastCalledWith(1, 'madden')
    expect(screen.getByTestId('where')).toHaveTextContent('season=1')
  })

  it('shows loading while waiting for the API', async () => {
    client.getPlayoffPicture.mockReturnValue(new Promise(() => {}))
    show()
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText(/No playoff picture yet/)).not.toBeInTheDocument()
  })

  it.each(['getSeasons', 'getPlayoffPicture'])('shows an error when %s fails', async method => {
    client[method].mockRejectedValue(new Error('unavailable'))
    show()
    expect(await screen.findByText(/Could not load playoff picture/)).toBeInTheDocument()
    expect(screen.queryByText(/No playoff picture yet/)).not.toBeInTheDocument()
  })

  it('shows an empty state when no seasons exist', async () => {
    client.getSeasons.mockResolvedValue([])
    show()
    expect(await screen.findByText(/No playoff picture yet/)).toBeInTheDocument()
    expect(client.getPlayoffPicture).not.toHaveBeenCalled()
  })

  it('falls back to Picture and Madden for unknown query values', async () => {
    show('/playoffs?tab=unknown&rules=unknown')
    await screen.findByRole('region', { name: 'AFC' })
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Picture')
    expect(screen.getByTestId('where')).toHaveTextContent('tab=picture')
  })

  it('registers the page and adds the navigation entry without a Beta label', async () => {
    render(<MemoryRouter initialEntries={['/playoffs?view=table']}><App /></MemoryRouter>)
    await screen.findByRole('region', { name: 'AFC' })
    const link = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /Playoffs/ })
    expect(link).toHaveAttribute('href', '/playoffs')
    expect(within(link).queryByText('Beta')).not.toBeInTheDocument()
  })
})

it.each([17, null])('shows one clinch key for the table and bracket icons only while regular-season games remain (nextWeek %s)', async nextWeek => {
  const data = response({ nextWeek })
  const row = data.conferences[0].seeds[0]
  client.getPlayoffPicture.mockResolvedValue(data)
  client.getPlayoffClinch.mockResolvedValue({ teams: [{ team: row.team, playoffs: 'clinched' }] })
  render(<MemoryRouter initialEntries={['/playoffs']}><PlayoffsPage /></MemoryRouter>)
  const bracket = await screen.findByRole('region', { name: 'AFC bracket' })
  expect(await screen.findAllByLabelText('Clinch key')).toHaveLength(1)
  expect(within(screen.getByRole('table', { name: 'AFC playoff picture' })).getByRole('button', { name: 'Clinched playoffs' })).toBeInTheDocument()
  if (nextWeek != null) expect(within(bracket).getByRole('button', { name: 'Clinched playoffs' })).toBeInTheDocument()
  else expect(within(bracket).queryByRole('button', { name: 'Clinched playoffs' })).not.toBeInTheDocument()
})

it('shows the picture table above the bracket with identical seeds and inferred marks and no view switch', async () => {
  const data = response()
  data.conferences.forEach(c => { c.seeds[0].seedSource = 'inferred' })
  client.getPlayoffPicture.mockResolvedValue(data)
  render(<MemoryRouter initialEntries={['/playoffs']}><PlayoffsPage /></MemoryRouter>)
  await screen.findByRole('region', { name: 'AFC bracket' })
  expect(screen.queryByRole('group', { name: 'Picture view' })).not.toBeInTheDocument()
  const firstTable = screen.getByRole('table', { name: 'AFC playoff picture' })
  expect(firstTable.compareDocumentPosition(screen.getByRole('region', { name: 'AFC bracket' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  for (const c of data.conferences) {
    const bracket = screen.getByRole('region', { name: `${c.name} bracket` })
    const table = screen.getByRole('table', { name: `${c.name} playoff picture` })
    for (const row of c.seeds) {
      expect(within(bracket).getByRole('link', { name: row.team.abbrName })).toHaveAttribute('href', `/teams/${row.team.abbrName}?season=105`)
      expect(within(table).getByRole('link', { name: row.team.displayName }).closest('tr').children[0]).toHaveTextContent(String(row.seed))
    }
    expect(within(bracket).getByText('1*')).toBeInTheDocument()
    expect(within(table).getByRole('link', { name: c.seeds[0].team.displayName }).closest('tr').children[0]).toHaveTextContent('1*')
  }
  expect(screen.getAllByText(INFERRED_LEGEND)).toHaveLength(1)
  expect(client.getPlayoffPicture).toHaveBeenCalledTimes(1)
})
