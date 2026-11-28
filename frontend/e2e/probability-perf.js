import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkBackend, checkPort } from './check-backend.js'
import { capturePages } from './screenshots.js'

const frontend = resolve(fileURLToPath(new URL('..', import.meta.url)))
const repo = resolve(frontend, '..')
const runs = Math.max(10, Number(process.env.PERF_RUNS) || 12)
const median = values => { const v = [...values].sort((a, b) => a - b); return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2 }

async function measure(browser, directory, port, baseline = false) {
  execFileSync('npm', ['run', 'build'], { cwd: directory, stdio: 'inherit' })
  const server = spawn(process.execPath, [resolve(directory, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: directory, stdio: 'inherit', env: process.env })
  try {
    const url = `http://127.0.0.1:${port}`
    let ready = false
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode != null) throw new Error(`Production preview exited with ${server.exitCode}`)
      try { if ((await fetch(url)).ok) { ready = true; break } } catch {}
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    if (!ready) throw new Error(`Production preview did not start at ${url}`)
    const times = []
    for (let i = 0; i <= runs; i++) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
      try {
        await page.goto(`${url}/playoffs?tab=picture`)
        await page.getByRole('table', { name: /AFC playoff picture/ }).waitFor()
        await page.evaluate(async () => {
          await Promise.all(['/api/playoffs/odds', '/api/playoffs/championship'].map(async path => {
            const season = new URLSearchParams(location.search).get('season') ?? (await (await fetch('/api/seasons')).json()).at(-1)
            const response = await fetch(`${path}?season=${season}&rules=madden`)
            if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
          }))
        })
        await page.evaluate(() => {
          window.probabilityStart = null
          document.addEventListener('click', e => { if (e.target.closest('[role="tab"]')?.textContent.includes('Probability')) window.probabilityStart = performance.now() }, { capture: true, once: true })
          window.probabilityDone = new Promise(resolve => {
            const observer = new MutationObserver(() => {
              if (document.querySelector('table[aria-label="AFC playoff probability"] tbody tr')) {
                observer.disconnect()
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - window.probabilityStart)))
              }
            })
            observer.observe(document.body, { childList: true, subtree: true })
          })
        })
        await page.getByRole('tab', { name: 'Probability', exact: true }).click()
        await page.getByRole('table', { name: 'AFC playoff probability', exact: true }).waitFor()
        const elapsed = await page.evaluate(() => window.probabilityDone)
        if (i) times.push(elapsed)
      } finally { await page.close() }
    }
    if (baseline) await capturePages(browser, url, 'master')
    return { median: median(times), runs: times }
  } finally {
    if (server.exitCode == null) {
      const exited = new Promise(resolve => server.once('exit', resolve))
      server.kill()
      await exited
    }
  }
}

try {
  await checkBackend()
  await checkPort(4174)
  await checkPort(4175)
  const master = mkdtempSync(resolve(tmpdir(), 'mobile-tips-master-'))
  const archive = resolve(master, 'master.tar')
  execFileSync('git', ['archive', '--output', archive, 'master'], { cwd: repo })
  execFileSync('tar', ['-xf', archive, '-C', master], { cwd: repo })
  const masterFrontend = resolve(master, 'frontend')
  execFileSync('npm', ['ci'], { cwd: masterFrontend, stdio: 'inherit' })
  const config = resolve(masterFrontend, 'vite.config.js')
  writeFileSync(config, readFileSync(config, 'utf8').replace('  test:', "  preview: { proxy: { '/api': { target: process.env.BACKEND_URL ?? 'http://localhost:8080', changeOrigin: true } } },\n  test:"))
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch()
  try {
    const baseline = await measure(browser, masterFrontend, 4174, true)
    const branch = await measure(browser, frontend, 4175)
    const difference = branch.median - baseline.median
    const result = { runs, masterMs: baseline.median, branchMs: branch.median, differenceMs: difference, differencePercent: difference / baseline.median * 100, lazyMountRequired: difference > 10 && difference / baseline.median > 0.2, baseline, branch }
    mkdirSync(resolve(frontend, 'test-results'), { recursive: true })
    writeFileSync(resolve(frontend, 'test-results/probability-perf.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result, null, 2))
    if (result.lazyMountRequired) process.exitCode = 1
  } finally { await browser.close() }
} catch (error) { console.error(error.message); process.exitCode = 1 }
