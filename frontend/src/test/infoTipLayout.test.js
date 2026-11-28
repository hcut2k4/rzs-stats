import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('gives touch tips a larger hit area without changing layout', () => {
  const css = readFileSync('src/index.css', 'utf8')
  const rules = [...css.matchAll(/([^{}]*\.info-tip[^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }))
  expect(rules.length).toBeGreaterThan(0)
  for (const { body } of rules.filter(rule => !rule.selector.includes('::'))) expect(body).not.toMatch(/\b(display|min-width|min-height|width|height|padding|margin)\s*:/)
  expect(rules.some(rule => rule.selector.includes('::after') && /position:\s*absolute/.test(rule.body))).toBe(true)
})
