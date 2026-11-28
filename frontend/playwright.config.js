import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'chromium-iphone', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
    ...(process.env.E2E_WEBKIT === '1' ? [{ name: 'webkit-iphone', use: { ...devices['iPhone 13'] } }] : []),
  ],
  webServer: { command: 'vite build && vite preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: false, timeout: 120000 },
})
