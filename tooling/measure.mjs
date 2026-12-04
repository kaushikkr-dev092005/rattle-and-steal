import { mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { chromium, devices } from 'playwright'
import { base } from './client.mjs'

const out = process.env.WORKSHOP_ARTIFACTS || '.local/artifacts'
const executablePath = process.env.CHROME_PATH || (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined)
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ executablePath, args: ['--enable-webgl', '--enable-unsafe-swiftshader'] })
try {
  for (const [name, config] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['mobile-emulation', devices['Pixel 7']]]) {
    const context = await browser.newContext({ ...config, baseURL: base })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: out + '/' + name + '-menu.png' })
    const initial = await page.evaluate(() => performance.getEntriesByType('resource').reduce((sum, entry) => sum + entry.transferSize, 0) + performance.getEntriesByType('navigation')[0].transferSize)
    const started = Date.now()
    await page.getByRole('button', { name: /Quick Table/ }).click()
    await page.locator('.workshop-canvas canvas').waitFor({ timeout: 20_000 })
    const canvas = Date.now() - started
    await page.screenshot({ path: out + '/' + name + '-table.png' })
    const frames = await page.evaluate(() => new Promise(resolve => {
      const durations = []
      let prior
      let first
      function frame(t) {
        first ??= t
        if (prior !== undefined) durations.push(t - prior)
        prior = t
        if (t - first < 5000) { requestAnimationFrame(frame); return }
        durations.sort((a, b) => a - b)
        const graphics = document.querySelector('.workshop-canvas canvas')
        const webgl = graphics?.getContext('webgl2')
        const ext = webgl?.getExtension('WEBGL_debug_renderer_info')
        resolve({ meanFps: Math.round(1000 * durations.length / (t - first)), p95FrameMs: Math.round(durations[Math.ceil(durations.length * .95) - 1]), renderer: ext ? webgl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'Unknown', buffer: [graphics?.width, graphics?.height] })
      }
      requestAnimationFrame(frame)
    }))
    console.log(JSON.stringify({ name, browser: browser.version(), initialTransferBytes: initial, quickTableCanvasMs: canvas, ...frames, errors }))
    await context.close()
  }
} finally { await browser.close() }
