import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import useTooltipTrigger from '../utils/useTooltipTrigger'

afterEach(() => vi.unstubAllGlobals())

it.each([[true, 'click'], [false, 'hover']])('uses the pointer media query when coarse is %s', (matches, trigger) => {
  const media = { matches, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  vi.stubGlobal('matchMedia', vi.fn(() => media))
  const { result } = renderHook(useTooltipTrigger)
  expect(window.matchMedia).toHaveBeenCalledWith('(pointer: coarse)')
  expect(result.current).toBe(trigger)
})

it('falls back to hover without matchMedia', () => {
  vi.stubGlobal('matchMedia', undefined)
  const { result } = renderHook(useTooltipTrigger)
  expect(result.current).toBe('hover')
})

it('follows pointer changes and unsubscribes on unmount', () => {
  const media = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  vi.stubGlobal('matchMedia', vi.fn(() => media))
  const { result, unmount } = renderHook(useTooltipTrigger)
  const listener = media.addEventListener.mock.calls[0][1]
  expect(media.addEventListener).toHaveBeenCalledWith('change', listener)
  act(() => { media.matches = true; listener() })
  expect(result.current).toBe('click')
  act(() => { media.matches = false; listener() })
  expect(result.current).toBe('hover')
  unmount()
  expect(media.removeEventListener).toHaveBeenCalledWith('change', listener)
})
