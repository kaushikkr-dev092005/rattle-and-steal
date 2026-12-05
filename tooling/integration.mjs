import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { utimes } from 'node:fs/promises'
import { base, WorkshopClient, pause } from './client.mjs'
import { markerTime } from '../shared/marker.ts'
import WebSocket from 'ws'

const clients = []
async function connect(origin) {
  const client = new WorkshopClient(origin)
  clients.push(client)
  await client.wait('READY')
  await client.syncClock() // like the browser, sync before any timed play
  return client
}
async function join(client, mode) {
  client.send({ type: 'JOIN_ROOM', mode })
  return client.wait('SESSION')
}
async function phase(client, type, from = -1) {
  return (await client.wait('ROOM_STATE', ({ room }) => room.phase === type && room.step > from, 24000)).room
}
const health = async () => (await fetch(base + '/api/health')).json()
try {
  const denied = new WorkshopClient('https://example.invalid')
  clients.push(denied)
  await assert.rejects(() => denied.wait('READY'), /403/)
  // A read-only globe viewer joins first and must only ever see anonymized steals.
  const wall = []
  const viewer = new WebSocket(base.replace(/^http/, 'ws') + '/api/globe', { origin: base })
  viewer.on('message', data => wall.push(JSON.parse(data.toString())))
  await new Promise((resolve, reject) => { viewer.once('open', resolve); viewer.once('error', reject) })
  const first = await connect()
  first.socket.send('a malformed payload')
  await first.wait('ERROR', msg => msg.message === 'Invalid workshop message.')
  await join(first, 'public')
  const lobby = await phase(first, 'lobby')
  assert.equal(lobby.players.filter(p => !p.bot && p.connected).length, 1)
  const peers = await Promise.all([connect(), connect(), connect()])
  await Promise.all(peers.map(client => join(client, 'public')))
  const table = [first, ...peers]
  const start = await phase(first, 'turn')
  const byID = id => table.find(client => client.session.player === id)
  assert.equal(start.players.filter(p => !p.bot && p.connected).length, 4)
  assert.ok(table.every(p => p.session.code === first.session.code))
  for (const client of peers) {
    const snapshot = await phase(client, 'turn')
    assert.deepEqual(snapshot.gifts, start.gifts)
    assert.equal(snapshot.gifts.some(gift => 'treasure' in gift || 'content' in gift || 'owner' in gift), false)
  }
  const player = byID(start.actor)
  const rival = table.find(client => client !== player)
  const gift = start.gifts[0]
  rival.send({ type: 'SELECT_GIFT', gift: gift.id, step: start.step })
  await rival.wait('ERROR', msg => msg.message === 'Wait for your turn.')
  player.send({ type: 'SHAKE_GIFT', gift: gift.id, step: start.step, intensity: .7, pan: .2 })
  const { cue } = await player.wait('GIFT_SOUND_CUE')
  assert.ok(cue.hits.length > 0)
  assert.ok(cue.acoustic && typeof cue.acoustic.material === 'string' && cue.acoustic.pieces >= 1, 'the private cue carries an acoustic signature')
  assert.ok(!rival.queue.some(msg => msg.type === 'GIFT_SOUND_CUE'))
  assert.ok(![first, ...peers].some(client => client.queue.some(msg => msg.type === 'ROOM_STATE' && JSON.stringify(msg).includes('acoustic'))), 'room state never carries acoustics')
  const action = { type: 'SELECT_GIFT', gift: gift.id, step: start.step }
  const id = randomUUID()
  player.send(action, id)
  player.send(action, id)
  const reveal = await phase(first, 'reveal', start.step)
  assert.equal(reveal.gifts[0].owner, player.session.player)
  const next = await phase(first, 'turn', reveal.step)
  const attacker = byID(next.actor)
  attacker.send({ type: 'REQUEST_STEAL', gift: gift.id, step: next.step })
  const conflict = await phase(first, 'battle', next.step)
  assert.ok(conflict.battle)
  const copies = await Promise.all(peers.map(client => phase(client, 'battle', next.step)))
  assert.ok(copies.every(room => JSON.stringify(room.battle) === JSON.stringify(conflict.battle)))
  const clock = attacker.estimate
  console.log('Attacker clock sync: rtt', Math.round(clock.rtt), 'ms, offset', Math.round(clock.offset), 'ms, jitter', Math.round(clock.jitter), 'ms')
  const { start: timestamp, targets, speeds } = conflict.battle
  assert.ok(Array.isArray(speeds) && speeds.length === targets.length, 'the seeded marker speed pattern is public')
  // Aim at the moment the seeded marker crosses each target. Presses carry the claimed server time (same machine, so the clocks agree).
  await Promise.all(targets.map((target, i) => pause(Math.max(0, timestamp + (i + markerTime(target, speeds[i])) * 750 - attacker.serverNow())).then(() => {
    attacker.send({ type: 'BATTLE_INPUT', step: conflict.step, ts: attacker.serverNow() })
    attacker.send({ type: 'BATTLE_INPUT', step: conflict.step, ts: attacker.serverNow() + 10_000 }) // forged future stamp, must be refused
  })))
  await first.wait('BATTLE_STATE', msg => msg.step === conflict.step && msg.tension > 0)
  const replacement = await phase(first, 'replacement', conflict.step)
  assert.equal(replacement.actor, player.session.player)
  assert.equal(replacement.gifts[0].owner, attacker.session.player)
  player.send({ type: 'SELECT_GIFT', step: replacement.step, gift: replacement.gifts.find(g => !g.owner).id })
  let lastStep = replacement.step
  while (first.room?.phase !== 'results') {
    const { room } = await first.wait('ROOM_STATE', msg => msg.room.step > lastStep, 24000)
    lastStep = room.step
    if (room.phase === 'turn') byID(room.actor).send({ type: 'SELECT_GIFT', step: room.step, gift: room.gifts.find(g => !g.owner).id })
  }
  const results = first.room
  assert.equal(results.players.length, 4)
  await pause(150)
  assert.equal(wall[0].type, 'GLOBE_SNAPSHOT')
  const heists = wall.filter(message => message.type === 'GLOBE_EVENT')
  assert.ok(heists.length >= 1, 'the steal reached the public globe')
  const wallText = JSON.stringify(wall)
  for (const secret of [...table.map(client => client.session.player), ...table.map(client => client.session.token), ...results.players.map(p => p.name)]) assert.ok(!wallText.includes(secret), 'the globe carries no player id, token or name')
  assert.match(results.replay, /^[A-Za-z0-9_-]{16}$/)
  const replay = await fetch(base + '/api/replay/' + results.replay)
  assert.equal(replay.status, 200)
  const record = await replay.json()
  assert.equal(record.schema, 2)
  assert.ok(record.timeline.some(entry => entry.t === 'battle'))
  assert.ok(!/seed|token/.test(JSON.stringify(record)), 'the replay carries no seed or token')
  assert.equal((await fetch(base + '/api/replay/AAAAAAAAAAAAAAAA')).status, 404)
  viewer.close()
  assert.ok(results.players.every(player => player.inventory.length === 2))
  const fromPeers = await Promise.all(peers.map(client => phase(client, 'results')))
  assert.ok(fromPeers.every(room => JSON.stringify(room.players) === JSON.stringify(results.players)))
  const sizeCheck = await connect()
  sizeCheck.socket.send('x'.repeat(2500))
  const close = await new Promise(resolve => sizeCheck.socket.once('close', resolve))
  assert.equal(close, 1009)
  console.log('Four public WebSockets, duplicate and malformed messages, private cues, synchronized battle, scores and payload limit passed.')
  table.forEach(client => client.close())

  if (process.env.WORKSHOP_RESTART === '1') {
    assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Restart rehearsal is local only')
    const resident = await connect()
    const seat = await join(resident, 'private')
    const before = await phase(resident, 'lobby')
    let startedAt = 0
    for (let attempt = 0; attempt < 100; attempt++) {
      const info = await health()
      if (info.pending === 0 && info.persistence === 'Saved to persistent storage') {
        startedAt = Date.now() - info.uptime
        break
      }
      if (attempt === 99) throw new Error('Persistent checkpoint was not acknowledged')
      await pause(75)
    }
    const stopped = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Netlify Server entry did not reload')), 12000)
      resident.socket.once('close', () => { clearTimeout(timer); resolve() })
    })
    const entry = new URL('../netlify/server/index.ts', import.meta.url)
    await utimes(entry, new Date(), new Date())
    await stopped
    const status = await health()
    assert.ok(Date.now() - status.uptime > startedAt + 100, 'Server uptime did not reset')
    const resumed = await connect()
    resumed.send({ type: 'RECONNECT', code: seat.code, token: seat.token })
    assert.equal((await resumed.wait('SESSION')).player, seat.player)
    const restored = await phase(resumed, 'lobby')
    assert.equal(restored.code, before.code)
    assert.deepEqual(restored.players, before.players)
    assert.ok((await health()).reconnects >= status.reconnects + 1)
    console.log('Netlify Dev Server restart restored the same seat from its Blobs sandbox.')
  }
} finally { clients.forEach(client => client.close()) }
