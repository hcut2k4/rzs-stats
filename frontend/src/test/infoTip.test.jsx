import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import InfoTip from '../components/InfoTip'
import { SortTh } from '../components/SortTh'
import ExportMenu from '../components/ExportMenu'

const panel = () => document.querySelector('[data-tip-panel]')

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    return this === document.documentElement ? new DOMRect(0, 0, 1024, 768) : new DOMRect(100, 100, 120, 24)
  })
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1024)
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(768)
})
afterEach(() => vi.restoreAllMocks())

it('toggles on touch taps without opening on touch hover', async () => {
  const user = userEvent.setup()
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button', { name: 'Metric' })
  expect(trigger).toHaveAccessibleDescription('Definition')
  fireEvent.pointerEnter(trigger, { pointerType: 'touch' })
  await new Promise(resolve => setTimeout(resolve, 180))
  expect(panel()).not.toBeInTheDocument()
  for (const open of [true, false]) {
    await user.pointer([{ target: trigger, keys: '[TouchA>]' }, { keys: '[/TouchA]' }])
    await waitFor(() => expect(!!panel()).toBe(open))
  }
})

it('opens on mouse hover and permits the pointer over the floating text', async () => {
  const user = userEvent.setup()
  render(<InfoTip text="Definition">Metric</InfoTip>)
  await user.hover(screen.getByRole('button'))
  await waitFor(() => expect(panel()).toBeInTheDocument())
  fireEvent.mouseEnter(panel())
  expect(panel()).toHaveAttribute('aria-hidden', 'true')
})

it('supports focus, Escape, Enter, Space and outside dismissal', async () => {
  const user = userEvent.setup()
  render(<><InfoTip text="Definition">Metric</InfoTip><button>Outside</button></>)
  await user.tab()
  await waitFor(() => expect(panel()).toBeInTheDocument())
  await user.keyboard('{Escape}')
  expect(panel()).not.toBeInTheDocument()
  await user.keyboard('{Enter}')
  expect(panel()).toBeInTheDocument()
  await user.keyboard(' ')
  expect(panel()).not.toBeInTheDocument()
  await user.keyboard('{Enter}')
  await user.click(screen.getByRole('button', { name: 'Outside' }))
  expect(panel()).not.toBeInTheDocument()
})

it('opens only the latest tip, including a focused tip followed by a hovered tip', async () => {
  const user = userEvent.setup()
  render(<><InfoTip text="First definition">First</InfoTip><InfoTip text="Second definition">Second</InfoTip></>)
  await user.tab()
  expect(panel()).toHaveTextContent('First definition')
  await user.hover(screen.getByRole('button', { name: 'Second' }))
  await waitFor(() => expect(panel()).toHaveTextContent('Second definition'))
  expect(document.querySelectorAll('[data-tip-panel]')).toHaveLength(1)
})

it('does not activate its clickable row and cleans up when unmounted', async () => {
  const click = vi.fn()
  const user = userEvent.setup()
  const { unmount } = render(<div onClick={click}><InfoTip text="Definition">Metric</InfoTip></div>)
  await user.click(screen.getByRole('button'))
  expect(click).not.toHaveBeenCalled()
  await user.hover(screen.getByRole('button'))
  await waitFor(() => expect(panel()).toBeInTheDocument())
  unmount()
  await act(async () => {})
  expect(panel()).not.toBeInTheDocument()
})

it('sorts on click, Enter and Space and explains on hover', async () => {
  const sort = vi.fn()
  const user = userEvent.setup()
  render(<table><thead><tr><SortTh tip="Column definition" sortKey="metric" state={{ key: 'other' }} onSort={sort}>Metric</SortTh></tr></thead></table>)
  const button = screen.getByRole('button', { name: 'Metric' })
  fireEvent.click(button)
  expect(sort).toHaveBeenCalledTimes(1)
  expect(panel()).not.toBeInTheDocument()
  await user.hover(button)
  await waitFor(() => expect(panel()).toBeInTheDocument())
  button.focus()
  await user.keyboard('{Enter} ')
  expect(sort).toHaveBeenCalledTimes(3)
  expect(button).toHaveAccessibleDescription('Column definition')
})

it('resolves Guide at render time and shows groups, notes and export help', async () => {
  const user = userEvent.setup()
  const spec = { name: 'Table', rows: [], cols: [{ label: 'Export only', desc: 'Hidden column' }], guide: [{ label: 'SoS', group: 'Schedule', desc: 'Uses previous-season results.' }], notes: ['Frozen projection'] }
  const show = value => <MemoryRouter><ExportMenu spec={value} /></MemoryRouter>
  const { rerender } = render(show(spec))
  const guide = screen.getByRole('button', { name: /Guide/ })
  await user.click(guide)
  expect(screen.getByRole('dialog')).toHaveTextContent('ScheduleSoSUses previous-season results.')
  expect(screen.getByRole('dialog')).toHaveTextContent('Frozen projection')
  for (const format of ['XLSX', 'CSV', 'PNG', 'AI']) expect(screen.getByRole('dialog')).toHaveTextContent(format)
  expect(screen.queryByText('Hidden column')).not.toBeInTheDocument()
  rerender(show({ ...spec, guide: [{ label: 'SoS', desc: 'Uses current-season results; margin cap 14.' }] }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Uses current-season results; margin cap 14.')
  await user.click(screen.getByRole('button', { name: 'Close guide' }))
  await waitFor(() => expect(guide).toHaveFocus())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  rerender(show({ ...spec, guide: false }))
  expect(screen.queryByRole('button', { name: /Guide/ })).not.toBeInTheDocument()
  rerender(show({ ...spec, guide: undefined, cols: [{ label: 'Name' }] }))
  expect(screen.queryByRole('button', { name: /Guide/ })).not.toBeInTheDocument()
})

it('keeps descriptions out of table cell text while preserving accessible descriptions', async () => {
  const { container } = render(<table><tbody><tr><td><InfoTip text="Metric definition">42%</InfoTip></td></tr></tbody></table>)
  await act(async () => {})
  expect(container.querySelector('td').textContent).toBe('42%')
  expect(screen.getByRole('button', { name: '42%' })).toHaveAccessibleDescription('Metric definition')
})

it('names text triggers from their children and icon triggers from their label', () => {
  render(<><InfoTip text="Metric definition"><span>Metric</span></InfoTip><InfoTip text="Icon definition" label="Icon details"><svg aria-hidden="true" /></InfoTip></>)
  expect(screen.getByRole('button', { name: 'Metric' })).toHaveAccessibleName('Metric')
  expect(screen.getByRole('button', { name: 'Icon details' })).toHaveAccessibleName('Icon details')
})

it('keeps the Guide open when the window scrolls after opening', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter><ExportMenu spec={{ name: 'Table', rows: [], cols: [{ label: 'Metric', desc: 'Definition' }] }} /></MemoryRouter>)
  await user.click(screen.getByRole('button', { name: /Guide/ }))
  expect(screen.getByRole('dialog')).toBeVisible()
  fireEvent.scroll(window)
  await act(async () => {})
  expect(screen.getByRole('dialog')).toBeVisible()
})

it('keeps a touch tip open after a scroll event while its anchor remains visible', async () => {
  const user = userEvent.setup()
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button', { name: 'Metric' })
  await user.pointer([{ target: trigger, keys: '[TouchA>]' }, { keys: '[/TouchA]' }])
  await waitFor(() => expect(panel()).toBeInTheDocument())
  fireEvent.scroll(window)
  await act(async () => {})
  expect(panel()).toBeInTheDocument()
})
