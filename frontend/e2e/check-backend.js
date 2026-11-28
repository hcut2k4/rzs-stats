import { createServer } from 'node:net'

export async function checkPort(port) {
  await new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', error => reject(new Error(`Verification port ${port} is unavailable: ${error.message}`)))
    server.listen(port, '127.0.0.1', () => server.close(resolve))
  })
}

export async function checkBackend() {
  const backend = process.env.BACKEND_URL ?? 'http://localhost:8080'
  try {
    const response = await fetch(`${backend}/api/seasons`, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const seasons = await response.json()
    if (!Array.isArray(seasons) || !seasons.length) throw new Error('no synced seasons')
  } catch (error) {
    throw new Error(`Browser verification needs a reachable backend with synced data at ${backend}. Start ./dev.sh and sync from Admin. ${error.message}`)
  }
}
if (process.argv[1]?.endsWith('/check-backend.js')) {
  checkBackend().then(() => checkPort(4173)).catch(error => { console.error(error.message); process.exitCode = 1 })
}
