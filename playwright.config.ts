import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'node:fs'

const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath = process.env.CHROME_PATH ?? (process.platform === 'win32' && existsSync(localChrome) ? localChrome : undefined)
const baseURL = process.env.WORKSHOP_URL || 'http://localhost:8888'
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 100_000,
  workers: 1,
  use: {
    ...devices['Desktop Chrome'], baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure',
    launchOptions: { executablePath, args: ['--enable-webgl', '--enable-unsafe-swiftshader'] },
  },
  webServer: process.env.WORKSHOP_URL ? undefined : {
    command: 'npm run dev',
    url: baseURL + '/api/health',
    timeout: 90_000,
    reuseExistingServer: true,
  },
})
