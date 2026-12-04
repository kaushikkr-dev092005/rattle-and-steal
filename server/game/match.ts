import { createHmac } from 'node:crypto'
import { MAX_INSPECTIONS, ROUNDS, type ClientMessage, type GameEvent, type GiftView, type Mode, type Phase, type PlayerView, type RoomView, type SoundCue, type ThemeView } from '../../shared/protocol.ts'
import { createBattle, publicBattle, pull, pullFair, strength, updateTension, TICK_MS, type Battle, type FairConfig } from '../battles/timing.ts'
import { botPullTimes, chooseBotAction, personalities, reactions, type Personality } from '../bots/strategy.ts'
import { heistOfTheMatch, type ReplayEntry } from '../../shared/replay.ts'
import type { BanterEvent } from '../ai/personas.ts'
import type { GiftSpec } from '../ai/packs.ts'
import { acousticSignature, catalog, clueDescriptions, derivedStream, soundCue } from './catalog.ts'

export type Player = { id: string; name: string; personality?: Personality; connected: boolean; steals: number }
export type Gift = { id: string; style: number; slot: number; content: number; owner?: string; contests: number }
export type Match = {
  code: string; mode: Mode; seed: string; draws: number; phase: Phase; step: number; round: number; deadline: number;
  players: Player[]; gifts: Gift[]; previous: Gift[]; order: string[]; turn: number; actor?: string;
  inspected: string[]; heard: Record<string, string>; botAt: number; events: GameEvent[]; battle?: Battle;
  reveal?: RoomView['reveal']; winners: string[];
  // Optional, additive fields. A themed pack re-skins names, clues and acoustics only. Values, rarity and models stay the catalog's.
  theme?: ThemeView; pack?: GiftSpec[]; banterId?: string; tape?: PressRecord[]; timeline?: ReplayEntry[]; replayId?: string;
}
// Bot banter. Lines are written ahead of time and chosen with a stream that never touches match.draws, so words cannot change outcomes.
export type BanterProvider = (event: BanterEvent, who: Player, extra?: { sound?: string }) => string | undefined
export type Context = { banter?: BanterProvider; fair?: FairConfig; steal?: (from: string, to: string) => void }
// Every judged press, accepted or not, with the sender's claimed server time and the server's receive time.
export type PressRecord = { k: 'press'; step: number; p: string; claimed: number; received: number; ok: boolean; why?: string }
const TAPE_CAP = 300
type Action = Extract<ClientMessage, { type: 'INSPECT_GIFT' | 'SHAKE_GIFT' | 'SELECT_GIFT' | 'REQUEST_STEAL' | 'BATTLE_INPUT' }>
type Move = Omit<Extract<Action, { type: 'INSPECT_GIFT' | 'SELECT_GIFT' | 'REQUEST_STEAL' }>, 'v' | 'id'> |
  Omit<Extract<Action, { type: 'SHAKE_GIFT' }>, 'v' | 'id'> | Omit<Extract<Action, { type: 'BATTLE_INPUT' }>, 'v' | 'id'>
type Result = { error?: string; cue?: SoundCue; changed?: boolean }
export const TURN_MS = 20000
const REPLACEMENT_MS = 13000

export function createMatch(code: string, mode: Mode, seed: string | number): Match {
  return { code, mode, seed: String(seed), draws: 0, phase: 'lobby', step: 0, round: 0, deadline: 0, players: [], gifts: [], previous: [], order: [], turn: 0, inspected: [], heard: {}, botAt: 0, events: [], winners: [] }
}
export function random(match: Match) {
  return createHmac('sha256', match.seed).update(String(match.draws++)).digest().readUInt32BE() / 4294967296
}
export function shuffle<T>(match: Match, values: T[]) {
  const shuffled = [...values]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random(match) * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled
}
const TIMELINE_CAP = 160
function record(match: Match, entry: ReplayEntry) {
  const line = match.timeline ??= []
  if (line.length < TIMELINE_CAP) line.push(entry)
}
function note(match: Match, kind: GameEvent['kind'], text: string, at: number) {
  match.events.push({ kind, text, at })
}
function player(match: Match, id?: string) {
  return match.players.find(player => player.id === id)
}
function assisted(player: Player) { return !!player.personality || !player.connected }
function personality(player: Player, match: Match) { return player.personality ?? personalities[match.players.indexOf(player)] }
function changePhase(match: Match, phase: Phase, deadline: number) {
  match.phase = phase
  match.deadline = deadline
  match.step++
}
function setActor(match: Match, id: string, now: number, replacement = false) {
  match.actor = id
  match.inspected = []
  match.heard = {}
  match.botAt = now + 1050 + random(match) * 850
  changePhase(match, replacement ? 'replacement' : 'turn', now + (replacement ? REPLACEMENT_MS : TURN_MS))
}
function beginRound(match: Match, now: number) {
  match.round++
  match.order = shuffle(match, match.players.map(p => p.id))
  match.turn = 0
  const contents = shuffle(match, catalog.map((_, i) => i)).slice(0, 5)
  const styles = shuffle(match, [0, 1, 2, 3, 4])
  match.gifts = contents.map((content, slot) => ({ id: `${match.round}-${slot}`, slot, style: styles[slot], content, contests: 0 }))
  note(match, 'round', `Round ${match.round} begins.`, now)
  record(match, { t: 'round', at: now, round: match.round })
  setActor(match, match.order[0], now)
}
export function startMatch(match: Match, now: number) {
  if (match.phase !== 'lobby' || !match.players.length) return false
  const roster = match.mode === 'quick'
    ? ['Hoarder', 'Chaos Uncle', 'Detective'] as const
    : shuffle(match, [...personalities])
  while (match.players.length < 4) {
    const bot = roster[match.players.length - 1]
    match.players.push({ id: `bot-${match.players.length}`, name: bot, personality: bot, connected: true, steals: 0 })
  }
  beginRound(match, now)
  return true
}
// The public treasure for a content index: the catalog's value, rarity and model, with a themed name when a pack is active.
export function treasureOf(match: Pick<Match, 'pack'> | undefined, content: number) {
  const treasure = { ...catalog[content].treasure }
  const spec = match?.pack?.[content]
  if (spec) treasure.name = spec.name
  return treasure
}
// Moves every absolute deadline forward by the time a table spent frozen during a restart, so timers resume where they stopped.
export function shiftMatch(match: Match, ms: number) {
  if (!(ms > 0)) return
  if (match.deadline > 0) match.deadline += ms
  if (match.botAt > 0) match.botAt += ms
  if (match.reveal) { match.reveal.at += ms; match.reveal.until += ms }
  const battle = match.battle
  if (!battle) return
  battle.start += ms
  battle.end += ms
  for (const times of Object.values(battle.botTimes)) for (let i = 0; i < times.length; i++) if (times[i] >= 0) times[i] += ms
  if (battle.last) for (const id of Object.keys(battle.last)) battle.last[id] += ms
}
export function giftView(gift: Gift, match?: Match): GiftView {
  const { id, style, slot, owner, contests } = gift
  return { id, style, slot, contests, ...(owner ? { owner, treasure: treasureOf(match, gift.content) } : {}) }
}
export function publicPlayers(match: Match): PlayerView[] {
  return match.players.map(({ id, name, personality, connected, steals }, seat) => {
    const inventory = [...match.previous, ...match.gifts].filter(g => g.owner === id).map(g => treasureOf(match, g.content))
    return { id, name, bot: !!personality, connected: connected && !personality, assisted: !connected && !personality, seat, steals, inventory, score: inventory.reduce((sum, gift) => sum + gift.value, 0) }
  })
}
function heistView(match: Match): RoomView['heist'] {
  if (match.phase !== 'results') return
  const heist = heistOfTheMatch(match as Pick<Match, 'timeline'> & { timeline: ReplayEntry[] })
  return heist && { attacker: heist.attacker, defender: heist.defender, gift: heist.gift.name, value: heist.gift.value, margin: Math.round(heist.margin * 1000) / 1000, stolen: heist.stolen }
}
export function snapshot(match: Match, viewer: string, at: number): RoomView {
  const { code, mode, phase, step, round, deadline, actor, order, reveal, winners } = match
  return {
    code, mode, phase, step, round, deadline, actor, at, order, reveal, winners,
    host: match.players[0]?.id, players: publicPlayers(match), gifts: match.gifts.map(g => giftView(g, match)), ...(match.theme && { theme: { ...match.theme } }),
    ...(match.phase === 'results' && match.replayId && { replay: match.replayId }), ...(heistView(match) && { heist: heistView(match) }),
    inspected: viewer === actor ? [...match.inspected] : [],
    events: match.events.slice(-12), battle: match.battle && publicBattle(match.battle),
  }
}
function say(match: Match, ctx: Context | undefined, who: Player | undefined, event: BanterEvent, now: number, extra?: { sound?: string }) {
  if (!ctx?.banter || !who?.personality) return
  const line = ctx.banter(event, who, extra)?.slice(0, 140)
  const last = match.events.at(-1)
  if (!line || (last?.kind === 'banter' && now - last.at < 1200)) return
  note(match, 'banter', `${who.name}: “${line}”`, now)
}
function revealGift(match: Match, gift: Gift, id: string, now: number, ctx?: Context) {
  gift.owner = id
  const treasure = treasureOf(match, gift.content)
  const name = player(match, id)?.name
  const extra = treasure.model === 'coal' ? ' The fireplace has competition.' : treasure.model === 'tin' ? ' It’s mostly air.' : ''
  note(match, 'reveal', `${name} unwrapped ${treasure.name}.${extra}`, now)
  match.reveal = { gift: gift.id, player: id, at: now, until: now + 2700 }
  changePhase(match, 'reveal', match.reveal.until)
  record(match, { t: 'reveal', at: now, player: id, gift: treasure })
  say(match, ctx, player(match, id), 'reveal', now)
}
function nextTurn(match: Match, now: number, ctx?: Context) {
  match.reveal = undefined
  match.turn++
  if (match.turn < match.order.length) {
    setActor(match, match.order[match.turn], now)
    return
  }
  match.gifts = match.gifts.filter(g => g.owner)
  match.actor = undefined
  if (match.round < ROUNDS) {
    note(match, 'round', 'The first exchange is complete.', now)
    changePhase(match, 'round-end', now + 5200)
    return
  }
  const scores = publicPlayers(match)
  const highest = Math.max(...scores.map(p => p.score))
  match.winners = scores.filter(p => p.score === highest).map(p => p.id)
  changePhase(match, 'results', 0)
  const bots = match.players.filter(p => p.personality)
  const botWon = bots.find(p => match.winners.includes(p.id))
  say(match, ctx, botWon ?? bots[0], botWon ? 'win' : 'lose', now)
}
function beginBattle(match: Match, gift: Gift, id: string, now: number, ctx?: Context) {
  gift.contests++
  const battle = createBattle(gift.id, id, gift.owner!, now, () => random(match), ctx?.fair)
  for (const combatant of [id, gift.owner!]) {
    const p = player(match, combatant)!
    if (assisted(p)) battle.botTimes[combatant] = botPullTimes(battle.start, battle.targets, personality(p, match), () => random(match), battle.speeds)
  }
  match.battle = battle
  changePhase(match, 'battle', battle.end + (battle.grace ?? 0))
}
// One force per beat, zero for a beat nobody pulled on. The stored pulls array is sparse.
const perBeat = (battle: Battle, id: string) => Array.from({ length: battle.targets.length }, (_, beat) => Math.round((battle.pulls[id][beat] ?? 0) * 1000) / 1000)
function finishBattle(match: Match, now: number, ctx?: Context) {
  const battle = match.battle!
  const gift = match.gifts.find(g => g.id === battle.gift)!
  const stolen = strength(battle, battle.attacker) > strength(battle, battle.defender)
  record(match, {
    t: 'battle', at: now, attacker: battle.attacker, defender: battle.defender, gift: treasureOf(match, gift.content), targets: [...battle.targets],
    ...(battle.speeds && { speeds: [...battle.speeds] }), winner: stolen ? battle.attacker : battle.defender,
    forces: { [battle.attacker]: perBeat(battle, battle.attacker), [battle.defender]: perBeat(battle, battle.defender) },
  })
  if (stolen) {
    ctx?.steal?.(battle.defender, battle.attacker)
    gift.owner = battle.attacker
    player(match, battle.attacker)!.steals++
    note(match, 'steal', `${player(match, battle.attacker)!.name} stole ${treasureOf(match, gift.content).name}!`, now)
    setActor(match, battle.defender, now, true)
    const attacker = player(match, battle.attacker)
    if (attacker?.personality) say(match, ctx, attacker, 'stealWin', now)
    else say(match, ctx, player(match, battle.defender), 'stealLoss', now)
  } else {
    note(match, 'defend', `${player(match, battle.defender)!.name} held on to ${treasureOf(match, gift.content).name}.`, now)
    setActor(match, battle.attacker, now, true)
    const defender = player(match, battle.defender)
    if (defender?.personality) say(match, ctx, defender, 'stealWin', now)
    else say(match, ctx, player(match, battle.attacker), 'stealLoss', now)
  }
  match.battle = undefined
}
export function applyMove(match: Match, id: string, move: Move, now: number, latency = 0, ctx?: Context): Result {
  if (move.step !== match.step || !player(match, id) || now >= match.deadline) return { error: 'That moment has passed.' }
  if (move.type === 'BATTLE_INPUT') {
    const battle = match.battle
    if (!battle) return { error: 'Wait for the next beat.' }
    if (ctx?.fair && move.ts !== undefined && battle.speeds) {
      const verdict = pullFair(battle, id, move.ts, now, latency * 2, ctx.fair)
      const tape = match.tape ??= []
      if (tape.length < TAPE_CAP) tape.push({ k: 'press', step: match.step, p: id, claimed: move.ts, received: now, ok: verdict.ok, ...(!verdict.ok && { why: verdict.why }) })
      return verdict.ok ? { changed: true } : { error: 'Wait for the next beat.' }
    }
    return pull(battle, id, now, latency) ? { changed: true } : { error: 'Wait for the next beat.' }
  }
  if ((match.phase !== 'turn' && match.phase !== 'replacement') || match.actor !== id) return { error: 'Wait for your turn.' }
  const gift = match.gifts.find(g => g.id === move.gift)
  if (!gift) return { error: 'That present is unavailable.' }
  if (move.type === 'REQUEST_STEAL') {
    if (match.phase !== 'turn' || !gift.owner || gift.owner === id || gift.contests >= 2) return { error: 'That gift cannot be contested.' }
    beginBattle(match, gift, id, now, ctx)
    return { changed: true }
  }
  if (gift.owner) return { error: 'That present is already open.' }
  if (move.type === 'SELECT_GIFT') {
    revealGift(match, gift, id, now, ctx)
    return { changed: true }
  }
  const inspected = match.inspected.includes(gift.id)
  if (!inspected && match.inspected.length >= MAX_INSPECTIONS) return { error: 'You have used both inspections.' }
  if (!inspected) match.inspected.push(gift.id)
  if (move.type === 'SHAKE_GIFT') {
    const cue = soundCue(gift.content, gift.id, move.intensity, move.pan, () => random(match))
    const spec = match.pack?.[gift.content]
    const { material, massClass, hollowness, pieces } = spec ?? catalog[gift.content].acoustics
    cue.acoustic = acousticSignature(match.seed, gift.id, move.seq ?? 0, { material, massClass, hollowness, pieces })
    match.heard[gift.id] = cue.clue // bots keep judging the sound family, so a themed pack cannot change their policy
    if (spec) cue.clue = spec.clue
    return { cue, changed: !inspected }
  }
  return { changed: !inspected }
}
// A bot sometimes makes a claim about what it heard. The SERVER decides whether the claim is truthful, from a stream
// that never touches the match draw counter. The claim names only a sound family, never a parcel, slot or gift.
export function claimOrShake(match: Match, ctx: Context | undefined, bot: Player, gift: string, cue: SoundCue | undefined, now: number) {
  if (!ctx?.banter || !cue || !bot.personality) return
  const draw = derivedStream(match.seed, 'claim:' + match.step + ':' + gift)
  if (draw() >= .6) { say(match, ctx, bot, 'shake', now); return }
  const truthful = draw() < .5
  const heard = match.heard[gift]
  const others = clueDescriptions.filter(text => text !== heard)
  const sound = truthful ? heard : others[Math.floor(draw() * others.length)]
  say(match, ctx, bot, truthful ? 'bluffTruth' : 'bluffLie', now, { sound })
}
function automatedMove(match: Match, p: Player, now: number, ctx?: Context) {
  const unopened = match.gifts.filter(g => !g.owner).map(g => giftView(g))
  const kind = personality(p, match)
  if (match.inspected.length < (kind === 'Detective' ? 2 : 1) && now + 650 < match.deadline) {
    const options = unopened.filter(g => !match.inspected.includes(g.id))
    const sample = options[Math.floor(random(match) * options.length)]
    if (sample) {
      const shaken = applyMove(match, p.id, { type: 'SHAKE_GIFT', step: match.step, gift: sample.id, intensity: .6, pan: 0 }, now)
      match.botAt = now + 700 + random(match) * 600
      claimOrShake(match, ctx, p, sample.id, shaken.cue, now)
      return
    }
  }
  const players = publicPlayers(match)
  const legal = match.phase === 'turn' ? match.gifts.filter(g => g.owner && g.owner !== p.id && g.contests < 2).map(g => giftView(g, match)) : []
  const decision = chooseBotAction({ personality: kind, player: players.find(other => other.id === p.id)!, players, unopened, stealable: legal, heard: match.heard, random: () => random(match) })
  if (decision.type === 'REQUEST_STEAL') note(match, 'reaction', `${p.name}: “${ctx?.banter?.('steal', p)?.slice(0, 140) ?? reactions[kind]}”`, now)
  applyMove(match, p.id, { ...decision, step: match.step }, now, 0, ctx)
}
export function nextWake(match: Match, now: number) {
  switch (match.phase) {
    case 'results': return 0
    case 'battle': return Math.min(match.deadline, now + TICK_MS)
    case 'turn':
    case 'replacement': return assisted(player(match, match.actor)!) ? Math.min(match.deadline, match.botAt) : match.deadline
    default: return match.deadline
  }
}
export function advance(match: Match, now: number, ctx?: Context) {
  if (match.phase === 'battle') {
    const battle = match.battle!
    for (const [id, times] of Object.entries(battle.botTimes)) {
      for (let i = 0; i < times.length; i++) {
        if (times[i] >= 0 && times[i] <= now) {
          if (player(match, id)?.connected && !player(match, id)?.personality) continue
          pull(battle, id, times[i])
          times[i] = -1
        }
      }
    }
    updateTension(battle)
    if (now >= battle.end + (battle.grace ?? 0)) finishBattle(match, now, ctx)
    return
  }
  if (match.phase === 'round-end' && now >= match.deadline) {
    match.previous.push(...match.gifts)
    beginRound(match, now)
    return
  }
  if (match.phase === 'reveal' && now >= match.deadline) {
    nextTurn(match, now, ctx)
    return
  }
  if (match.phase !== 'turn' && match.phase !== 'replacement') return
  const p = player(match, match.actor)!
  if (now >= match.deadline) {
    const remaining = match.gifts.filter(g => !g.owner)
    revealGift(match, remaining[Math.floor(random(match) * remaining.length)], p.id, now, ctx)
  } else if (assisted(p) && now >= match.botAt) {
    automatedMove(match, p, now, ctx)
  }
}
