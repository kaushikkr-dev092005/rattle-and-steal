import { devices, expect, test, type Page } from '@playwright/test'
import type { RoomView, ServerMessage } from '../../shared/protocol.ts'

const gameplay = (page: Page) => {
  let room: RoomView | undefined
  let player = ''
  let sessions = 0
  let cue = false
  let opened = false
  let battle = false
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('websocket', ws => {
    if (!ws.url().endsWith('/api/socket')) return
    ws.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as ServerMessage
      if (message.type === 'ROOM_STATE') {
        room = message.room
        if (room.phase === 'reveal') opened = true
        if (room.phase === 'battle') battle = true
      }
      if (message.type === 'SESSION') { player = message.player; sessions++ }
      if (message.type === 'GIFT_SOUND_CUE') cue = true
    })
  })
  return {
    get room() { return room }, get player() { return player }, get sessions() { return sessions }, get cue() { return cue },
    get opened() { return opened }, get battle() { return battle }, errors,
  }
}
async function settings(page: Page) {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('checkbox', { name: 'Always show visual sound clues' }).check()
  await page.getByLabel('Graphics').selectOption('Low')
  await page.keyboard.press('Escape')
}
test('title, settings and inspector show the live runtime', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Rattle and Steal' })).toBeVisible()
  await page.getByRole('button', { name: 'How to Play' }).click()
  await expect(page.getByRole('heading', { name: 'Time your pull' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Mute audio' }).click()
  await expect(page.getByRole('button', { name: 'Unmute audio' })).toBeVisible()
  await settings(page)
  await page.getByRole('button', { name: 'Behind the Workshop' }).click()
  await expect(page.getByText('Netlify Server process')).toBeVisible()
  await expect(page.getByText('Active rooms', { exact: true })).toBeVisible()
})
test('Quick Table completes a two-round game and can play again', async ({ page }) => {
  const game = gameplay(page)
  await page.goto('/')
  await settings(page)
  const start = Date.now()
  await page.getByRole('button', { name: /Quick Table/ }).click()
  await expect(page.locator('.workshop-canvas canvas')).toBeVisible({ timeout: 14_000 })
  console.log('Quick Table canvas ready in', Date.now() - start, 'ms')
  let inspected = false
  while (game.room?.phase !== 'results') {
    if (!game.room || !['turn', 'replacement'].includes(game.room.phase) || game.room.actor !== game.player || !(await page.locator('.connection.online').isVisible())) {
      if (game.room?.phase === 'battle') {
        const pull = page.getByRole('button', { name: /Pull Space/ })
        if (await pull.isEnabled({ timeout: 180 }).catch(() => false)) await pull.click({ timeout: 200 }).catch(() => {})
      }
      await page.waitForTimeout(200)
      continue
    }
    const phase = game.room.phase
    const step = game.room.step
    const selected = page.locator('.gift-chip').filter({ hasText: /^(Cranberry|Evergreen|Gingerbread|Winter ivory|Mulled wine)$/ }).first()
    const steal = game.room.gifts.find(g => g.owner && g.owner !== game.player && g.contests < 2)
    if (phase === 'turn' && steal?.treasure && inspected && !game.battle) {
      await page.locator('.gift-chip').getByText(steal.treasure.name, { exact: true }).click()
      await page.getByRole('button', { name: 'Try to steal' }).click()
      await expect(page.getByRole('heading', { name: 'Time your pull!' })).toBeVisible()
      continue
    }
    if (!inspected) {
      const stage = (await page.locator('.workshop-canvas canvas').boundingBox())!
      const gift = game.room.gifts.find(g => !g.owner)!
      const [worldX, worldZ] = [[-1.66,-1.10],[0,-1.52],[1.66,-1.08],[-1.02,.61],[1.02,.61]][gift.slot]
      const zoom = Math.min(stage.width / 8, stage.height / 5.7)
      const x = stage.x + stage.width / 2 + worldX * zoom
      const y = stage.y + stage.height / 2 - (.29 * .802 - worldZ * .597) * zoom
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 48, y - 46, { steps: 2 })
      await page.waitForTimeout(170)
      await page.mouse.move(x - 21, y + 19, { steps: 2 })
      await page.mouse.up()
      await expect.poll(() => game.cue).toBe(true)
      await expect(page.locator('.visual-clue')).toBeVisible()
      inspected = true
    } else await selected.focus()
    await selected.press('Enter')
    const unwrap = page.getByRole('button', { name: /Unwrap/ })
    if (game.room.step !== step) continue
    await unwrap.click({ timeout: 4000 })
    await expect(page.locator('.reveal-card')).toBeVisible()
    await page.waitForTimeout(250)
  }
  await expect(page.locator('.rankings li')).toHaveCount(4)
  expect(game.room.players.every(player => player.inventory.length === 2)).toBeTruthy()
  expect(game.opened).toBeTruthy()
  expect(game.errors).toEqual([])
  const finished = game.room!
  expect(finished.replay).toMatch(/^[A-Za-z0-9_-]{16}$/)
  if (finished.heist) {
    await expect(page.locator('.heist-box')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save card' })).toBeVisible()
  }
  const replayPage = await page.context().newPage()
  await replayPage.goto('/replay/?id=' + finished.replay)
  await expect(replayPage.getByRole('heading', { name: 'Match replay' })).toBeVisible()
  await expect(replayPage.getByRole('heading', { name: 'Final haul' })).toBeVisible()
  await replayPage.getByRole('button', { name: 'Next' }).click()
  await expect(replayPage.getByRole('list', { name: 'Match timeline' }).locator('li')).toHaveCount(1)
  await replayPage.close()
  await page.getByRole('button', { name: 'Play Again' }).click()
  await expect(page.getByRole('region', { name: '3D tabletop' })).toBeVisible()
})
test('two browser clients share a private table and reconnect to the same seat', async ({ browser, page }) => {
  const guestContext = await browser.newContext()
  const guest = await guestContext.newPage()
  const hostGame = gameplay(page)
  const guestGame = gameplay(guest)
  try {
    await page.goto('/')
    await page.getByRole('button', { name: 'Create Private Table', exact: true }).click()
    await page.getByRole('button', { name: 'Create a table', exact: true }).click()
    const link = await page.getByRole('textbox', { name: 'Invitation link' }).inputValue()
    await expect(page.getByRole('img', { name: /QR code that opens table/ })).toBeVisible()
    await guest.goto(link)
    await guest.getByRole('button', { name: 'Join table' }).click()
    await expect.poll(() => hostGame.room?.players.length).toBe(2)
    expect(hostGame.room?.players.every(p => p.connected && !p.bot)).toBe(true)
    await expect.poll(() => guestGame.sessions).toBe(1)
    const original = guestGame.player
    await guest.reload()
    await expect.poll(() => guestGame.sessions).toBe(2)
    expect(guestGame.player).toBe(original)
    await page.getByRole('button', { name: 'Start table' }).click()
    await expect.poll(() => guestGame.room?.round).toBe(1)
    await expect.poll(() => guestGame.room?.step).toBe(hostGame.room?.step)
    expect(guestGame.room?.gifts).toEqual(hostGame.room?.gifts)
    expect(hostGame.room?.players.filter(p => p.bot)).toHaveLength(2)
  } finally { await guestContext.close() }
})
test('touch layout and accessible shake stay usable on a mobile viewport', async ({ browser, baseURL }) => {
  const mobile = await browser.newContext({ ...devices['Pixel 7'], baseURL })
  try {
    const page = await mobile.newPage()
    const game = gameplay(page)
    await page.goto('/')
    await settings(page)
    await page.getByRole('button', { name: /Quick Table/ }).tap()
    await expect(page.locator('.workshop-canvas canvas')).toBeVisible({ timeout: 15_000 })
    await expect.poll(() => game.room?.actor === game.player, { timeout: 35_000 }).toBe(true)
    const gift = page.locator('.gift-chip').filter({ hasText: /^(Cranberry|Evergreen|Gingerbread|Winter ivory|Mulled wine)$/ }).first()
    const bounds = (await gift.boundingBox())!
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2
    const input = await mobile.newCDPSession(page)
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 81, y: y - 36 }] })
    await page.waitForTimeout(160)
    await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 9, y: y - 5 }] })
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => game.cue).toBe(true)
    await page.getByRole('button', { name: 'Shake', exact: true }).tap()
    await expect(page.locator('.visual-clue')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(game.errors).toEqual([])
  } finally { await mobile.close() }
})
test('a phone shake after an explicit tap reaches the server and plays back with a meter and vibration', async ({ browser, baseURL }) => {
  const mobile = await browser.newContext({ ...devices['Pixel 7'], baseURL })
  try {
    await mobile.addInitScript(() => {
      // Emulate an iOS-style permission prompt and a phone that streams motion events once permitted.
      let granted = false
      ;(DeviceMotionEvent as unknown as { requestPermission: () => Promise<string> }).requestPermission = async () => { granted = true; return 'granted' }
      setInterval(() => {
        if (!granted) return
        window.dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x: 20 * Math.sin(Date.now() / 30), y: 15, z: 10 }, interval: 16 }))
      }, 24)
      ;(window as unknown as { vibrations: number[][] }).vibrations = []
      navigator.vibrate = ((pattern: VibratePattern) => { (window as unknown as { vibrations: number[][] }).vibrations.push([pattern].flat()); return true }) as typeof navigator.vibrate
    })
    const page = await mobile.newPage()
    const game = gameplay(page)
    await page.goto('/')
    await settings(page)
    await page.getByRole('button', { name: /Quick Table/ }).tap()
    await expect(page.locator('.workshop-canvas canvas')).toBeVisible({ timeout: 15_000 })
    const enable = page.getByRole('button', { name: 'Enable phone shake' })
    await expect(enable).toBeVisible()
    await expect.poll(() => game.room?.actor === game.player, { timeout: 35_000 }).toBe(true)
    await page.locator('.gift-chip').filter({ hasText: /^(Cranberry|Evergreen|Gingerbread|Winter ivory|Mulled wine)$/ }).first().tap()
    expect(game.cue).toBe(false)
    await enable.tap()
    await expect(page.getByText('Phone shake on')).toBeVisible()
    await expect.poll(() => game.cue, { timeout: 8000 }).toBe(true)
    await expect(page.locator('.visual-clue .shake-meter i').first()).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { vibrations: number[][] }).vibrations.length)).toBeGreaterThan(0)
    expect(game.errors).toEqual([])
  } finally { await mobile.close() }
})
test('a server restart shows the elves banner, keeps the table clock frozen and resumes the same seat', async ({ page }) => {
  const secret = process.env.DEMO_SECRET
  test.skip(!secret, 'Start the dev server with DEMO_MODE=1 and DEMO_SECRET=<16+ chars>, and export the same DEMO_SECRET, to run this test.')
  const frames: Array<{ type: string; room?: RoomView; at: number }> = []
  page.on('websocket', ws => {
    if (!ws.url().endsWith('/api/socket')) return
    ws.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as ServerMessage
      if (['ROOM_STATE', 'SESSION', 'SERVER_RESTARTING'].includes(message.type)) frames.push({ type: message.type, room: message.type === 'ROOM_STATE' ? message.room : undefined, at: Date.now() })
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Quick Table/ }).click()
  await expect(page.locator('.workshop-canvas canvas')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.timer')).toBeVisible()
  const restart = page.request.post('/api/__demo/graceful-restart?hold=3000', { headers: { 'x-demo-secret': secret! } })
  const banner = page.getByRole('status').filter({ hasText: "Santa's elves are swapping the server" })
  await expect(banner).toBeVisible({ timeout: 8000 })
  const frozen = await page.locator('.timer').innerText()
  await page.waitForTimeout(1600)
  expect(await page.locator('.timer').innerText(), 'the visible clock holds still while the server is away').toBe(frozen)
  expect((await restart).status()).toBe(200)
  await expect(banner).toBeHidden({ timeout: 20_000 })
  await expect.poll(() => frames.filter(f => f.type === 'SESSION').length).toBe(2)
  const stop = frames.findIndex(f => f.type === 'SERVER_RESTARTING')
  const last = frames.slice(0, stop).findLast(f => f.type === 'ROOM_STATE')!
  const resumed = frames.slice(stop).find(f => f.type === 'ROOM_STATE')!
  expect(resumed.room!.step).toBe(last.room!.step)
  const remainingBefore = last.room!.deadline - frames[stop].at
  const remainingAfter = resumed.room!.deadline - resumed.room!.at
  expect(Math.abs(remainingAfter - remainingBefore), 'the 3 second outage did not consume the turn clock').toBeLessThan(900)
  await expect.poll(async () => frames.at(-1)!.room!.step, { timeout: 30_000 }).toBeGreaterThanOrEqual(resumed.room!.step) // and the game keeps going
  await expect(page.getByRole('region', { name: '3D tabletop' })).toBeVisible()
})
test('?debug=1 shows a clock-sync estimate built from at least eight samples', async ({ page }) => {
  await page.goto('/?debug=1')
  const overlay = page.getByLabel('Network debug')
  await expect(overlay).toBeVisible()
  await page.getByRole('button', { name: /Quick Table/ }).click()
  await expect(overlay).toContainText('fair tug on')
  await expect.poll(async () => Number(/samples (\d+)/.exec(await overlay.innerText())?.[1] ?? 0), { timeout: 8000 }).toBeGreaterThanOrEqual(8)
  const text = await overlay.innerText()
  for (const label of ['rtt', 'offset', 'jitter', 'compensation']) expect(text).toContain(label)
  expect(Number(/rtt ([\d.]+) ms/.exec(text)![1])).toBeLessThan(process.env.WORKSHOP_URL ? 1500 : 200) // a hosted site is further away than localhost
})
test('/globe is a live wall that is never empty and an unknown replay is a friendly dead end', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/globe')
  await expect(page.getByRole('heading', { name: 'Heist Globe' })).toBeVisible()
  await expect(page.locator('.globe-stage canvas')).toBeVisible()
  await expect(page.locator('.globe-state')).toContainText('Live', { timeout: 10_000 })
  await expect(page.getByRole('list', { name: 'Recent heists' }).locator('li').first()).toContainText('practice heist', { timeout: 10_000 })
  expect(await page.locator('.globe-stage canvas').evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBeGreaterThan(100)
  await page.goto('/replay/?id=AAAAAAAAAAAAAAAA')
  await expect(page.getByRole('heading', { name: 'Replay not found' })).toBeVisible()
  await page.goto('/replay/?id=not%20valid')
  await expect(page.getByRole('heading', { name: 'Game' }).or(page.getByRole('heading', { name: 'Rattle and Steal' }))).toBeVisible()
  expect(errors).toEqual([])
})
test('a spectator watches a public table by link, cheers, and the players see the crowd', async ({ browser, page }) => {
  const host = gameplay(page)
  const fanContext = await browser.newContext()
  const fan = await fanContext.newPage()
  const fanErrors: string[] = []
  fan.on('pageerror', error => fanErrors.push(error.message))
  try {
    await page.goto('/')
    await page.getByRole('button', { name: 'Play Online' }).click()
    await expect.poll(() => host.sessions, { timeout: 10_000 }).toBe(1)
    const code = (await page.evaluate(() => JSON.parse(sessionStorage.getItem('rattle-seat-v1')!).code)) as string
    // The watch menu lists live public tables by code and counts only.
    await fan.goto('/')
    await fan.getByRole('button', { name: 'Watch a table' }).click()
    await expect(fan.locator('.watch-row').filter({ hasText: code })).toBeVisible()
    await fan.keyboard.press('Escape')
    await fan.goto('/?watch=' + code)
    await expect(fan.getByText('You are watching this table')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.table-screen')).toBeVisible({ timeout: 30_000 }) // the table fills with bots after its countdown
    await expect(fan.getByText('You are in the crowd')).toBeVisible({ timeout: 10_000 })
    await expect(fan.getByRole('button', { name: 'Shake', exact: true })).toHaveCount(0)
    await fan.getByRole('button', { name: 'Cheer' }).click()
    await expect(page.locator('.crowd-meter')).toContainText('1 watching', { timeout: 5000 })
    await expect(fan.locator('.crowd-meter')).toBeVisible()
    await fan.getByRole('button', { name: 'Cheer' }).click({ timeout: 2000 })
    await fan.getByRole('button', { name: 'Cheer' }).click({ timeout: 2000, force: true }) // pressed again at once: the server keeps only the first of a pair
    expect(await fan.evaluate(() => sessionStorage.getItem('rattle-seat-v1'))).toBeNull()
    expect(fanErrors).toEqual([])
    expect(host.errors).toEqual([])
  } finally { await fanContext.close() }
})
test('a closed invitation produces a recoverable error', async ({ page }) => {
  await page.goto('/?table=00000')
  await page.getByRole('button', { name: 'Join table' }).click()
  await expect(page.getByText('This invitation is closed or the table is full.')).toBeVisible()
  await page.getByRole('button', { name: 'Return to workshop' }).click()
  await expect(page.getByRole('button', { name: /Quick Table/ })).toBeVisible()
})
test('the tabletop stays playable when WebGL is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...args: unknown[]) {
      if (id.startsWith('webgl') || id === 'experimental-webgl') return null
      return Reflect.apply(original, this, [id, ...args])
    } as typeof original
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Quick Table/ }).click()
  await expect(page.locator('.scene-fallback')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.gift-chip')).toHaveCount(5)
})
