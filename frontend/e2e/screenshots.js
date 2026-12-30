import { mkdir } from 'node:fs/promises'

export const shots = process.env.SHOTS_DIR ?? '/tmp/claude-1000/-home-honeycke-code-rzs-stats/a65f7475-6754-4680-bb08-1f7a13d0cb8c/scratchpad/shots'
export const routes = ['/', '/standings', '/standings?tab=history', '/standings?tab=weekly', '/standings?tab=sos', '/teams', '/elo', '/elo?tab=history', '/elo?tab=matchup', '/elo?tab=games', '/games', '/qb', { path: '/qb', tab: 'Movement' }, '/efficiency', '/efficiency?tab=offense', '/efficiency?tab=defense', '/playoffs', '/playoffs?tab=probability', '/playoffs?tab=leverage', '/playoffs?tab=whatif', '/about', '/changelog', '/admin']

export async function capturePages(browser, url, prefix) {
  const { devices, expect } = await import('@playwright/test')
  await mkdir(shots, { recursive: true })
  for (const [size, options] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['iphone', devices['iPhone 13']]]) {
    const page = await browser.newPage(options)
    try {
      await page.goto(`${url}/teams`)
      await expect(page.getByText('Loading…', { exact: true })).toHaveCount(0, { timeout: 45000 })
      const team = await page.locator('main a[href^="/teams/"]').first().getAttribute('href')
      if (!team) throw new Error('Screenshots need synced team data')
      const abbr = team.split('/').pop().split('?')[0]
      for (const route of [...routes, team, `/playoffs/${abbr}`]) {
        const path = route.path ?? route
        const name = route.tab ? `${path}-${route.tab}` : path
        await page.goto(`${url}${path}`)
        if (route.tab) await page.getByRole('tab', { name: route.tab, exact: true }).click()
        await expect(page.locator('h1')).toBeVisible()
        await expect(page.getByText('Loading…', { exact: true })).toHaveCount(0, { timeout: 45000 })
        await page.screenshot({ path: `${shots}/${prefix}-${size}-${name.replace(/[^a-z0-9]/gi, '_') || 'home'}.png`, fullPage: true })
      }
    } finally { await page.close() }
  }
}
