import { describe, expect, it } from 'vitest'
import { advance, applyMove, createMatch, nextWake, publicPlayers, snapshot, startMatch } from '../server/game/match.ts'
import { BEAT_MS } from '../shared/protocol.ts'

const date = 1765000000000
function table(seed: number, human = false) {
  const match = createMatch('TEST1', 'quick', seed)
  match.players.push({ id: 'human', name: 'Guest', connected: human, steals: 0 })
  startMatch(match, date)
  return match
}
describe('authoritative exchange', () => {
  it('keeps hidden identity and acoustic profile out of every unopened public slot', () => {
    const match = table(7, true)
    const actor = match.actor!
    const gift = match.gifts[0].id
    expect(Object.keys(snapshot(match, actor, date).gifts[0]).sort()).toEqual(['contests', 'id', 'slot', 'style'])
    expect(applyMove(match, actor, { type: 'SHAKE_GIFT', gift, step: match.step, intensity: .9, pan: .4 }, date + 100).cue?.hits.length).toBeGreaterThan(0)
    expect(snapshot(match, match.players.find(p => p.id !== actor)!.id, date).inspected).toEqual([])
    applyMove(match, actor, { type: 'INSPECT_GIFT', gift: match.gifts[1].id, step: match.step }, date + 101)
    const state = structuredClone(match)
    expect(applyMove(match, actor, { type: 'INSPECT_GIFT', gift: match.gifts[2].id, step: match.step }, date + 102).error).toBeTruthy()
    expect(match).toEqual(state)
  })
  it('rejects stale moves, enforces ownership and awards the attacker and replacement correctly', () => {
    const match = table(10, true)
    const owner = match.actor!
    const gift = match.gifts[0].id
    applyMove(match, owner, { type: 'SELECT_GIFT', gift, step: match.step }, date + 100)
    expect(match.gifts[0].owner).toBe(owner)
    advance(match, match.deadline)
    const attacker = match.actor!
    const previous = structuredClone(match)
    expect(applyMove(match, owner, { type: 'SELECT_GIFT', gift: match.gifts[1].id, step: match.step }, match.deadline - 1000).error).toBeTruthy()
    expect(match).toEqual(previous)
    applyMove(match, attacker, { type: 'REQUEST_STEAL', gift, step: match.step }, match.deadline - 1000)
    const battle = match.battle!
    battle.botTimes = {}
    for (const [i, target] of battle.targets.entries()) {
      const time = battle.start + (i + target) * BEAT_MS
      expect(applyMove(match, attacker, { type: 'BATTLE_INPUT', step: match.step }, time).changed).toBeTruthy()
      expect(applyMove(match, attacker, { type: 'BATTLE_INPUT', step: match.step }, time + 5).error).toBeTruthy()
    }
    advance(match, battle.end)
    expect(match.phase).toBe('replacement')
    expect(match.actor).toBe(owner)
    expect(match.gifts[0].owner).toBe(attacker)
    advance(match, match.deadline)
    expect(match.gifts.filter(g => g.owner === owner)).toHaveLength(1)
    advance(match, match.deadline)
    expect(match.turn).toBe(2)
  })
  it('awards a tied tug to the defender and refuses a third contest', () => {
    const match = table(53, true)
    const owner = match.actor!
    const gift = match.gifts[0]
    applyMove(match, owner, { type: 'SELECT_GIFT', gift: gift.id, step: match.step }, date + 100)
    advance(match, match.deadline)
    gift.contests = 2
    expect(applyMove(match, match.actor!, { type: 'REQUEST_STEAL', gift: gift.id, step: match.step }, match.deadline - 1000).error).toBeTruthy()
    gift.contests = 1
    const attacker = match.actor!
    applyMove(match, attacker, { type: 'REQUEST_STEAL', gift: gift.id, step: match.step }, match.deadline - 1000)
    match.battle!.botTimes = {}
    advance(match, match.deadline)
    expect(gift.owner).toBe(owner)
    expect(match.actor).toBe(attacker)
    expect(gift.contests).toBe(2)
  })
  it('completes 1,000 seeded matches with unique ownership, correct scores and balanced turn draws', () => {
    const starts = Array.from({ length: 4 }, () => [0, 0, 0, 0])
    const firstSlots = Array(12).fill(0) as number[]
    let steals = 0
    for (let seed = 1; seed <= 1000; seed++) {
      const match = table(seed)
      match.order.forEach((id, slot) => starts[match.players.findIndex(p => p.id === id)][slot]++)
      firstSlots[match.gifts[0].content]++
      let now = date
      let ticks = 0
      while (match.phase !== 'results' && ticks++ < 1200) {
        const wake = nextWake(match, now)
        if (wake < now) throw new Error('Deadline regressed')
        now = wake
        advance(match, now)
        const owners = match.gifts.flatMap(g => g.owner || [])
        if (owners.length !== new Set(owners).size || match.gifts.some(g => g.contests > 2)) throw new Error('Invalid ownership or contest count')
      }
      if (match.phase !== 'results' || match.round !== 2 || match.previous.length !== 4 || match.gifts.length !== 4) throw new Error('Incomplete match')
      const players = publicPlayers(match)
      if (!players.every(p => p.inventory.length === 2 && p.score === p.inventory.reduce((s, g) => s + g.value, 0))) throw new Error('Invalid inventory or score')
      if (!players.every(p => match.winners.includes(p.id) === (p.score === Math.max(...players.map(p => p.score))))) throw new Error('Invalid winners')
      steals += players.reduce((n, p) => n + p.steals, 0)
    }
    expect(starts.flat().every(count => count >= 190 && count <= 310)).toBe(true)
    expect(firstSlots.every(count => count >= 50 && count <= 120)).toBe(true)
    expect(steals).toBeGreaterThan(500)
  })
})
