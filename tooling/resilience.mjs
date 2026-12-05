// Drives a real match to a stealing battle, runs the demo graceful restart in the middle of it, then reconnects every seat
// and checks that the battle resumes with its remaining time intact and still resolves. Needs a server started with
// DEMO_MODE=1 and DEMO_SECRET=<16+ characters>, and the same DEMO_SECRET in this process.
import assert from 'node:assert/strict'
import { base, WorkshopClient, pause } from './client.mjs'
import { markerTime } from '../shared/marker.ts'

const secret = process.env.DEMO_SECRET
if (!secret) { console.log('Skipped: set DEMO_SECRET (and start the server with DEMO_MODE=1 and the same secret).'); process.exit(0) }
const HOLD = 2500
const clients = []
async function connect(sync = true) {
  const client = new WorkshopClient()
  clients.push(client)
  await client.wait('READY')
  if (sync) await client.syncClock()
  return client
}
const phase = async (client, type, from = -1) => (await client.wait('ROOM_STATE', ({ room }) => room.phase === type && room.step > from, 24000)).room
try {
  const table = await Promise.all([connect(), connect(), connect(), connect()])
  const seats = []
  for (const client of table) { client.send({ type: 'JOIN_ROOM', mode: 'public' }); seats.push(await client.wait('SESSION')) }
  const byId = id => table.find(client => client.session.player === id)
  const start = await phase(table[0], 'turn')
  byId(start.actor).send({ type: 'SELECT_GIFT', gift: start.gifts[0].id, step: start.step })
  const reveal = await phase(table[0], 'reveal', start.step)
  const next = await phase(table[0], 'turn', reveal.step)
  byId(next.actor).send({ type: 'REQUEST_STEAL', gift: start.gifts[0].id, step: next.step })
  const before = await phase(table[0], 'battle', next.step)
  // Server-stamped times only, so the check does not depend on this machine's clock or on how long the restart request takes.
  const remainingBefore = before.battle.end - before.at
  console.log('Battle had', Math.round(remainingBefore), 'ms left when last seen. Triggering the graceful restart, holding', HOLD, 'ms.')

  const closes = table.map(client => new Promise(resolve => client.socket.once('close', resolve)))
  const response = await fetch(base + '/api/__demo/graceful-restart?hold=' + HOLD, { method: 'POST', headers: { 'x-demo-secret': secret } })
  assert.equal(response.status, 200)
  assert.ok((await response.json()).restarted)
  assert.deepEqual(await Promise.all(closes), [1012, 1012, 1012, 1012], 'every socket is closed with the restart code')
  assert.ok(table.every(client => client.queue.some(message => message.type === 'SERVER_RESTARTING')))
  const denied = await fetch(base + '/api/__demo/graceful-restart', { method: 'POST', headers: { 'x-demo-secret': 'wrong-secret-value' } })
  assert.equal(denied.status, 404, 'the demo endpoint refuses a wrong secret')
  assert.equal((await fetch(base + '/api/__demo/graceful-restart')).status, 404, 'and refuses GET')

  // Every seat reconnects at the same moment, as real players' browsers do. The table thaws as soon as the first seat is back.
  const back = await Promise.all(table.map(async (old, index) => {
    const client = await connect(false) // no clock sync here: the first seat back wakes the table, and the clock offset is already known
    client.offset = old.offset
    client.send({ type: 'RECONNECT', code: seats[index].code, token: seats[index].token })
    assert.equal((await client.wait('SESSION')).player, old.session.player)
    return client
  }))
  const resumed = await phase(back[0], 'battle', next.step)
  const remainingNow = resumed.battle.end - resumed.at
  assert.equal(resumed.step, before.step, 'same phase revision after resume')
  // Time passes between the last snapshot and the freeze (the restart request travels). Without the freeze the outage, the hold
  // and the reconnect would also have been subtracted, more than 4 seconds here.
  const lost = remainingBefore - remainingNow
  assert.ok(remainingNow > 0 && lost >= -50 && lost < 2000, `battle had ${Math.round(remainingBefore)} ms, resumed with ${Math.round(remainingNow)} ms (lost ${Math.round(lost)} ms)`)
  assert.ok(resumed.battle.start - before.battle.start >= HOLD - 200, 'the battle window moved forward by the outage')
  assert.deepEqual(resumed.battle.speeds, before.battle.speeds)
  console.log('Resumed with', Math.round(remainingNow), 'ms left.')

  const attacker = back.find(client => client.session.player === resumed.battle.attacker)
  const { start: begins, targets, speeds } = resumed.battle
  await Promise.all(targets.map((target, i) => pause(Math.max(0, begins + (i + markerTime(target, speeds[i])) * 750 - attacker.serverNow())).then(() => {
    attacker.send({ type: 'BATTLE_INPUT', step: resumed.step, ts: attacker.serverNow() })
  })))
  const after = await phase(back[0], 'replacement', resumed.step)
  assert.equal(after.gifts[0].owner, resumed.battle.attacker, 'the attacker, who pressed on time after the restart, won the gift')
  console.log('Graceful restart in the middle of a battle: seats resumed, timers intact, battle resolved.')
} finally { clients.forEach(client => client.close()) }
