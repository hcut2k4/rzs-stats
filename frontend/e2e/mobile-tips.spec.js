import { test, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

import { routes, shots } from './screenshots.js'

async function settled(page) {
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.getByText('Loading…', { exact: true })).toHaveCount(0, { timeout: 45000 })
}

async function audit(page) {
  expect(await page.locator('a [role="button"], button [role="button"], label [role="button"]').count()).toBe(0)
  expect(await page.locator('[title]').evaluateAll(nodes => nodes.filter(n => !n.matches('button, a')).map(n => n.outerHTML))).toEqual([])
}

for (const route of routes) test(`page ${route.path ?? route}${route.tab ? ` ${route.tab}` : ''}`, async ({ page }, info) => {
  await page.goto(route.path ?? route)
  if (route.tab) await page.getByRole('tab', { name: route.tab, exact: true }).click()
  await settled(page)
  await audit(page)
  const guide = page.getByRole('button', { name: /Guide/ }).first()
  if (await guide.count()) {
    await guide.evaluate(node => node.scrollIntoView({ block: 'center' }))
    await guide.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Columns')
    await expect(dialog).toContainText('Exports')
    await expect(dialog.getByRole('link', { name: 'Full methodology on About' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(guide).toBeFocused()
  }
  await mkdir(shots, { recursive: true })
  await page.screenshot({ path: `${shots}/${info.project.name}-${`${route.path ?? route}${route.tab ? `-${route.tab}` : ''}`.replace(/[^a-z0-9]/gi, '_') || 'home'}.png`, fullPage: true })
})

test('team profile, meter semantics and playoff path', async ({ page }, info) => {
  await page.goto('/teams')
  await settled(page)
  const href = await page.locator('main a[href^="/teams/"]').first().getAttribute('href')
  expect(href, 'The backend must have synced team data').toBeTruthy()
  await page.goto(href)
  await settled(page)
  for (const section of ['Team Fingerprint', 'Truth Behind the Scoreboard', 'Season Arc', 'QB Room', 'Franchise History', 'Rivalries']) await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible()
  const meters = page.getByRole('meter')
  expect(await meters.count()).toBeGreaterThan(0)
  await expect(meters.first()).toHaveAttribute('aria-valuenow', /\d/)
  expect(await meters.first().ariaSnapshot()).toContain('meter')
  await audit(page)
  await page.screenshot({ path: `${shots}/${info.project.name}-team-profile.png`, fullPage: true })
  const abbr = href.split('/').pop().split('?')[0]
  await page.goto(`/playoffs/${abbr}`)
  await settled(page)
  await audit(page)
  await page.screenshot({ path: `${shots}/${info.project.name}-playoff-path.png`, fullPage: true })
})

test('sort, Guide parity, presets and form labels', async ({ page }) => {
  await page.goto('/qb')
  await settled(page)
  const header = page.locator('th[aria-sort]').first()
  const before = await header.getAttribute('aria-sort')
  await header.getByRole('button').click()
  expect(await header.getAttribute('aria-sort')).not.toBe(before)
  await expect(page.locator('[data-tip-panel]')).toHaveCount(0)
  await page.getByText('Min att', { exact: true }).click()
  await expect(page.locator('#qb-min-att')).toBeFocused()
  await page.getByRole('button', { name: /Guide/ }).first().click()
  await expect(page.getByRole('dialog')).toContainText('TANY/A')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Classic', exact: true }).click()
  await page.getByRole('button', { name: /Guide/ }).first().click()
  const definitions = await page.locator('thead button[aria-describedby]').evaluateAll(nodes => nodes.map(n => document.getElementById(n.getAttribute('aria-describedby')).textContent))
  for (const text of definitions) await expect(page.getByRole('dialog')).toContainText(text)
  await page.keyboard.press('Escape')
  const unqualified = page.getByLabel('Show unqualified (below the attempt minimum)')
  const checked = await unqualified.isChecked()
  await page.getByText('Show unqualified (below the attempt minimum)', { exact: true }).click()
  expect(await unqualified.isChecked()).toBe(!checked)
  await page.getByRole('tab', { name: 'Movement' }).click()
  await page.getByText('Compare with', { exact: true }).click()
  await expect(page.locator('#qb-window')).toBeFocused()
})

test('edge tips fit, dismiss, close when scrolled out of view and have separate touch targets', async ({ page, isMobile }) => {
  await page.goto('/playoffs?tab=probability')
  await settled(page)
  const triggers = page.locator('.info-tip')
  expect(await triggers.count()).toBeGreaterThan(0)
  const edges = [page.locator('tbody tr').first().locator('.info-tip').first(), page.getByRole('button', { name: 'Seed distribution details' }).first()]
  for (const trigger of edges) {
    await trigger.scrollIntoViewIfNeeded()
    if (isMobile) await trigger.tap()
    else await trigger.hover()
    const tip = page.locator('[data-tip-panel]')
    await expect(tip).toBeVisible()
    const box = await tip.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width)
    await page.locator('h1').click()
    await expect(tip).toHaveCount(0)
  }
  const bar = page.getByRole('button', { name: 'Seed distribution details' }).last()
  await bar.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'center' }))
  if (isMobile) await bar.tap()
  else await bar.hover()
  await expect(page.locator('[data-tip-panel]')).toBeVisible()
  await page.evaluate(() => window.scrollBy(0, 5))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.locator('[data-tip-panel]')).toBeVisible()
  await bar.evaluate(node => {
    node.closest('.overflow-x-auto').scrollTo({ left: 0 })
    window.scrollBy(0, -document.documentElement.scrollHeight)
  })
  await expect(page.locator('[data-tip-panel]')).toHaveCount(0)
  const overlaps = await page.locator('tbody tr').evaluateAll(rows => rows.flatMap(row => {
    const boxes = [...row.querySelectorAll('a, button, [role="button"]')].map(n => n.getBoundingClientRect()).filter(b => b.width && b.height)
    return boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1))
  }))
  expect(overlaps).toEqual([])
})

test('keyboard and mouse preserve tip interaction', async ({ page, isMobile }) => {
  await page.goto('/teams')
  await settled(page)
  const tip = page.getByRole('button', { name: 'PyPAT', exact: true })
  if (!isMobile) {
    await tip.hover()
    await expect(page.locator('[data-tip-panel]')).toBeVisible()
    await page.locator('[data-tip-panel]').hover()
    await expect(page.locator('[data-tip-panel]')).toBeVisible()
    await page.mouse.move(0, 0)
  }
  await tip.focus()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-tip-panel]')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.locator('[data-tip-panel]')).toHaveCount(0)
})

const chartsWithoutTooltips = new Map([
  ['/', 'The Home Trends mini-chart is a navigation preview linking to the full interactive chart.'],
])

async function checkCharts(page, isMobile, browserName) {
  const charts = page.locator('.recharts-wrapper')
  await expect(charts.first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  for (const chart of await charts.all()) {
    await chart.evaluate(node => node.scrollIntoView({ block: 'center' }))
    const tooltip = chart.locator('.recharts-tooltip-wrapper')
    const tooltipException = chartsWithoutTooltips.get(new URL(page.url()).pathname)
    if (tooltipException) {
      await expect(charts, tooltipException).toHaveCount(1)
      await expect(tooltip, tooltipException).toHaveCount(0)
    } else {
      await expect(tooltip).toHaveCount(1)
      const plot = await chart.locator('.recharts-cartesian-grid').boundingBox()
      expect(plot).toBeTruthy()
      const center = { x: plot.x + plot.width / 2, y: plot.y + plot.height / 2 }
      const symbols = await chart.locator('.recharts-scatter-symbol').evaluateAll(nodes => nodes.slice(0, 12).map(node => { const r = node.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }))
      const points = [center, center, center, ...symbols]
      for (const { x, y } of points) {
        if (isMobile) await page.touchscreen.tap(x, y)
        else await page.mouse.move(x, y)
        if (await tooltip.waitFor({ state: 'visible', timeout: 300 }).then(() => true, () => false)) break
      }
      await expect(tooltip).toBeVisible()
      await expect(tooltip).toHaveText(/\S/)
      const bounds = await tooltip.boundingBox()
      expect(bounds.x).toBeGreaterThanOrEqual(0)
      expect(bounds.y).toBeGreaterThanOrEqual(0)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize().height)
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await chart.evaluate(node => node.scrollIntoView({ block: 'center' }))
    const scrollable = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 5)
    if (!scrollable) continue
    const before = await page.evaluate(() => scrollY)
    const direction = await page.evaluate(() => scrollY + innerHeight < document.documentElement.scrollHeight - 5 ? 1 : -1)
    if (isMobile && browserName === 'chromium') {
      const session = await page.context().newCDPSession(page)
      try {
        const current = await chart.boundingBox()
        const x = Math.max(5, Math.min(page.viewportSize().width - 5, current.x + current.width / 2))
        const y = Math.max(200, Math.min(page.viewportSize().height - 200, current.y + current.height / 2))
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
        for (let step = 1; step <= 5; step++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - direction * step * 30 }] })
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      } finally { await session.detach() }
    } else await page.mouse.wheel(0, direction * 300)
    await expect.poll(() => page.evaluate(() => scrollY)).not.toBe(before)
    let last = -1
    await expect.poll(async () => { const y = await page.evaluate(() => scrollY); const still = y === last; last = y; return still }, { intervals: [150] }).toBe(true)
  }
}

for (const route of ['/', '/standings?tab=weekly', '/elo?tab=history', { path: '/qb', tab: 'Movement' }, '/efficiency', '/playoffs?tab=probability']) test(`chart tap and page scroll ${route.path ?? route}${route.tab ? ` ${route.tab}` : ''}`, async ({ page, isMobile, browserName }) => {
  await page.goto(route.path ?? route)
  if (route.tab) await page.getByRole('tab', { name: route.tab, exact: true }).click()
  await settled(page)
  if (route === '/playoffs?tab=probability') {
    const history = page.getByRole('button', { name: 'Over time', exact: true })
    if (await history.count()) await history.click()
  }
  await checkCharts(page, isMobile, browserName)
})

test('team charts respond to tap and permit page scroll', async ({ page, isMobile, browserName }) => {
  await page.goto('/teams')
  await settled(page)
  const team = await page.locator('main a[href^="/teams/"]').first().getAttribute('href')
  expect(team).toBeTruthy()
  await page.goto(team)
  await settled(page)
  await checkCharts(page, isMobile, browserName)
})
