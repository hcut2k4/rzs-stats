import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import SeriesTooltip from '../components/SeriesTooltip'

const payload = Array.from({ length: 32 }, (_, i) => ({ dataKey: String(i), name: `Team${i}`, value: i, stroke: '#000' }))

describe('SeriesTooltip', () => {
  it('shows the top eight teams by value and explains how to keep others visible', () => {
    render(<SeriesTooltip active payload={payload} label="Week 4" />)
    expect(screen.getAllByText(/^Team\d+$/).map(node => node.textContent)).toEqual(Array.from({ length: 8 }, (_, i) => `Team${31 - i}`))
    const footer = screen.getByText('+24 more · tap or click teams to keep them in the tooltip')
    expect(footer.parentElement).toHaveClass('whitespace-normal', 'max-w-[min(20rem,calc(100vw-1rem))]')
  })

  it('gives selectable chart series an accurate overflow hint', () => {
    render(<SeriesTooltip active payload={payload} moreHint="Select fewer teams to see them all" />)
    expect(screen.getByText('+24 more · Select fewer teams to see them all')).toBeInTheDocument()
    expect(screen.queryByText(/tap or click teams/)).not.toBeInTheDocument()
  })

  it('shows focused teams even when they are outside the leaders, matching numeric and string ids', () => {
    render(<SeriesTooltip active payload={payload} focus={new Set([0, '2'])} />)
    expect(screen.getAllByText(/^Team\d+$/).map(node => node.textContent)).toEqual(['Team2', 'Team0'])
    expect(screen.queryByText(/more/)).not.toBeInTheDocument()
  })

  it('still caps the rows when more than eight teams are focused', () => {
    render(<SeriesTooltip active payload={payload} focus={new Set(payload.slice(0, 12).map(entry => entry.dataKey))} />)
    expect(screen.getAllByText(/^Team\d+$/)).toHaveLength(8)
    expect(screen.getByText(/^\+4 more/)).toBeInTheDocument()
  })

  it('preserves zero values and skips teams without a value', () => {
    render(<SeriesTooltip active payload={[payload[0], { ...payload[1], value: null }, { ...payload[2], value: undefined }]} />)
    expect(screen.getByText('Team0')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
    expect(screen.queryByText('Team1')).not.toBeInTheDocument()
    expect(screen.queryByText('Team2')).not.toBeInTheDocument()
  })

  it('formats the heading, values and team names for the chart', () => {
    render(<SeriesTooltip active payload={[payload[1]]} label="4" labelFormatter={label => `Week ${label}`} formatValue={value => `${value.toFixed(1)}%`} nameFor={entry => `Name ${entry.dataKey}`} />)
    expect(screen.getByText('Week 4')).toBeInTheDocument()
    expect(screen.getByText('Name 1')).toBeInTheDocument()
    expect(screen.getByText('1.0%')).toBeInTheDocument()
  })

  it.each([{ active: false, payload }, { active: true, payload: [] }, { active: true, payload, focus: new Set(['missing']) }])('renders nothing without active values in the selected teams', props => {
    const { container } = render(<SeriesTooltip {...props} />)
    expect(container).toBeEmptyDOMElement()
  })
})
