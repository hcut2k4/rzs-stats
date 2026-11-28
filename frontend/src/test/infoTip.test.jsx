import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import InfoTip from '../components/InfoTip'
import { SortTh, useSorter } from '../components/SortTh'
import ExportMenu from '../components/ExportMenu'

const panel = () => document.querySelector('[data-tip-panel]')

function pointer(target, type, pointerType, relatedTarget = null) {
  const event = new MouseEvent(type, { bubbles: true, relatedTarget })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  act(() => { target.dispatchEvent(event) })
}

function tap(target, pointerType = 'touch') {
  pointer(target, 'pointerdown', pointerType)
  pointer(target, 'pointerup', pointerType)
  pointer(target, 'click', pointerType)
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    return this === document.documentElement ? new DOMRect(0, 0, 1024, 768) : new DOMRect(100, 100, 120, 24)
  })
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1024)
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(768)
})
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

it('toggles on touch taps without opening on touch hover', async () => {
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button', { name: 'Metric' })
  expect(trigger).toHaveAccessibleDescription('Definition')
  pointer(trigger, 'pointerover', 'touch')
  await new Promise(resolve => setTimeout(resolve, 180))
  expect(panel()).not.toBeInTheDocument()
  for (const open of [true, false]) {
    tap(trigger)
    await waitFor(() => expect(!!panel()).toBe(open))
    expect(screen.getByRole('button', { name: 'Metric' })).toBe(trigger)
  }
})

it('delays mouse opening and bridges the pointer from the trigger onto the panel', async () => {
  vi.useFakeTimers()
  const { unmount } = render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  pointer(trigger, 'pointerover', 'mouse')
  await act(async () => { vi.advanceTimersByTime(149) })
  expect(panel()).not.toBeInTheDocument()
  await act(async () => { vi.advanceTimersByTime(1) })
  const floating = panel()
  expect(floating).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByRole('button')).toBe(trigger)
  pointer(trigger, 'pointerout', 'mouse', document.body)
  await act(async () => { vi.advanceTimersByTime(50) })
  expect(panel()).toBe(floating)
  pointer(floating, 'pointerover', 'mouse', document.body)
  await act(async () => { vi.advanceTimersByTime(200) })
  expect(panel()).toBe(floating)
  pointer(floating, 'pointerout', 'mouse', document.body)
  await act(async () => { vi.advanceTimersByTime(99) })
  expect(panel()).toBe(floating)
  await act(async () => { vi.advanceTimersByTime(1) })
  expect(panel()).not.toBeInTheDocument()
  unmount()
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
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button', { name: 'Metric' })
  tap(trigger)
  await waitFor(() => expect(panel()).toBeInTheDocument())
  fireEvent.scroll(window)
  await act(async () => {})
  expect(panel()).toBeInTheDocument()
})

it.each(['touch', 'pen'])('does not open from %s pointer hover', async pointerType => {
  vi.useFakeTimers()
  const { unmount } = render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  pointer(trigger, 'pointerover', pointerType)
  await act(async () => { vi.advanceTimersByTime(200) })
  expect(panel()).not.toBeInTheDocument()
  pointer(trigger, 'pointerout', pointerType, document.body)
  pointer(trigger, 'pointerover', 'mouse', document.body)
  await act(async () => { vi.advanceTimersByTime(150) })
  expect(panel()).toBeInTheDocument()
  unmount()
})

it('keeps a hovered tip open when the mouse clicks its trigger', async () => {
  const user = userEvent.setup()
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  await user.hover(trigger)
  await waitFor(() => expect(panel()).toBeInTheDocument())
  await user.click(trigger)
  expect(panel()).toBeInTheDocument()
  await user.click(trigger)
  expect(panel()).toBeInTheDocument()
})

it('toggles on Enter down and Space up without replacing the focused trigger', async () => {
  const user = userEvent.setup()
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  await user.tab()
  await user.keyboard('{Escape}')
  await user.keyboard('{Enter>}')
  expect(panel()).toBeInTheDocument()
  await user.keyboard('{/Enter}')
  expect(panel()).toBeInTheDocument()
  await user.keyboard('[Space>]')
  expect(panel()).toBeInTheDocument()
  await user.keyboard('[/Space]')
  expect(panel()).not.toBeInTheDocument()
  await user.keyboard('[Space>]')
  expect(panel()).not.toBeInTheDocument()
  await user.keyboard('[/Space]')
  expect(panel()).toBeInTheDocument()
  expect(screen.getByRole('button')).toBe(trigger)
  expect(trigger).toHaveFocus()
})

it('opens only on focus-visible focus and closes on blur', async () => {
  const user = userEvent.setup()
  render(<><InfoTip text="Definition">Metric</InfoTip><button>Outside</button></>)
  const trigger = screen.getByRole('button', { name: 'Metric' })
  const matches = trigger.matches.bind(trigger)
  let visible = false
  vi.spyOn(trigger, 'matches').mockImplementation(selector => selector === ':focus-visible' ? visible : matches(selector))
  await act(async () => trigger.focus())
  expect(panel()).not.toBeInTheDocument()
  await user.tab()
  visible = true
  await user.tab({ shift: true })
  expect(panel()).toBeInTheDocument()
  await user.tab()
  expect(panel()).not.toBeInTheDocument()
})

it('dismisses on outside pointerdown before a click is released', async () => {
  render(<><InfoTip text="Definition">Metric</InfoTip><button>Outside</button></>)
  const trigger = screen.getByRole('button', { name: 'Metric' })
  tap(trigger)
  await waitFor(() => expect(panel()).toBeInTheDocument())
  pointer(document.body, 'pointerdown', 'touch')
  expect(panel()).not.toBeInTheDocument()
})

it('cancels a pending hover when unmounted and leaves no dismissal listeners while closed', async () => {
  vi.useFakeTimers()
  const add = vi.spyOn(document, 'addEventListener')
  const { unmount } = render(<InfoTip text="Definition">Metric</InfoTip>)
  expect(add.mock.calls.filter(([type]) => ['pointerdown', 'keydown'].includes(type))).toHaveLength(0)
  pointer(screen.getByRole('button'), 'pointerover', 'mouse')
  expect(vi.getTimerCount()).toBeGreaterThan(0)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
  await act(async () => { vi.advanceTimersByTime(1000) })
  expect(panel()).not.toBeInTheDocument()
})

it('clears the hover close timer and document dismissal listeners on unmount', async () => {
  vi.useFakeTimers()
  const add = vi.spyOn(document, 'addEventListener')
  const remove = vi.spyOn(document, 'removeEventListener')
  const { unmount } = render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  pointer(trigger, 'pointerover', 'mouse')
  await act(async () => { vi.advanceTimersByTime(150) })
  expect(panel()).toBeInTheDocument()
  pointer(trigger, 'pointerout', 'mouse', document.body)
  unmount()
  for (const [type, listener, options] of add.mock.calls.filter(([type]) => ['pointerdown', 'keydown'].includes(type))) {
    expect(remove).toHaveBeenCalledWith(type, listener, options)
  }
  expect(vi.getTimerCount()).toBe(0)
  expect(panel()).not.toBeInTheDocument()
})

it('toggles on assistive-technology clicks without preceding pointer events', () => {
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  fireEvent.click(trigger)
  expect(panel()).toBeInTheDocument()
  fireEvent.click(trigger)
  expect(panel()).not.toBeInTheDocument()
})

it('ignores a mouse activation and clears its source before the next synthesized click', () => {
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  tap(trigger, 'mouse')
  expect(panel()).not.toBeInTheDocument()
  fireEvent.click(trigger)
  expect(panel()).toBeInTheDocument()
})

it.each(['Enter', ' '])('toggles exactly once when %s activation also dispatches a click', async key => {
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  for (const open of [true, false]) {
    act(() => {
      fireEvent.keyDown(trigger, { key })
      fireEvent.keyUp(trigger, { key })
      fireEvent.click(trigger)
    })
    expect(!!panel()).toBe(open)
    await act(async () => {})
  }
  fireEvent.click(trigger)
  expect(panel()).toBeInTheDocument()
})

it('keeps a focus-visible tip open when the mouse enters and leaves', async () => {
  vi.useFakeTimers()
  const { unmount } = render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button')
  act(() => trigger.focus())
  expect(panel()).toBeInTheDocument()
  pointer(trigger, 'pointerover', 'mouse')
  pointer(trigger, 'pointerout', 'mouse', document.body)
  await act(async () => { vi.advanceTimersByTime(200) })
  expect(panel()).toBeInTheDocument()
  expect(panel()).toHaveClass('relative', 'before:absolute', 'before:-inset-2', "before:content-['']")
  unmount()
})

it('does not sort the table when the open header explanation is clicked', async () => {
  function Table() {
    const sorter = useSorter({ key: 'metric', asc: false })
    return <table><thead><tr><SortTh tip="Definition" sortKey="metric" state={sorter.sort} onSort={sorter.click}>Metric</SortTh></tr></thead><tbody>{sorter.apply([1, 2], { metric: value => value }).map(value => <tr key={value}><td>{value}</td></tr>)}</tbody></table>
  }
  const user = userEvent.setup()
  render(<Table />)
  await user.hover(screen.getByRole('button', { name: /Metric/ }))
  await waitFor(() => expect(panel()).toBeInTheDocument())
  pointer(panel(), 'pointerdown', 'mouse')
  fireEvent.click(panel())
  expect(screen.getByRole('columnheader')).toHaveAttribute('aria-sort', 'descending')
  expect(screen.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['2', '1'])
})

it('opens on keyboard focus when focus-visible selectors are unsupported', async () => {
  render(<InfoTip text="Definition">Metric</InfoTip>)
  const trigger = screen.getByRole('button', { name: 'Metric' })
  vi.spyOn(trigger, 'matches').mockImplementation(() => { throw new DOMException('Unsupported selector', 'SyntaxError') })
  act(() => trigger.focus())
  await waitFor(() => expect(panel()).toBeInTheDocument())
  act(() => trigger.blur())
  pointer(trigger, 'pointerdown', 'mouse')
  act(() => trigger.focus())
  expect(panel()).not.toBeInTheDocument()
})
