import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, AudioLines, Bell, Bot, Check, CircleHelp, Clock3, Crown, Gift, Hand, LockKeyhole, Radio, Smartphone, Snowflake, Sparkles, Swords, Tag, Trophy, UserRound, Volume2 } from 'lucide-react'
import { BEAT_MS, MAX_INSPECTIONS, TARGET_WIDTH, type GiftView, type PlayerView, type RoomView, type SoundCue } from '../../shared/protocol.ts'
import { audio } from '../audio/engine.ts'
import { motion, sendShake, useShaking } from '../game/interactions.ts'
import { enablePhoneShake, motionSupported, touchDevice, usePhoneShake } from '../game/phoneShake.ts'
import { planRattle } from '../audio/rattle.ts'
import { connection, live, pressStamp, serverNow } from '../network/connection.ts'
import { markerPos } from '../../shared/marker.ts'
import { saveCard } from '../game/heistCard.ts'
import { useWorkshop } from '../store/workshop.ts'
import { Ornament } from './Overlays.tsx'
import { CrowdMeter, CrowdPanel } from './Crowd.tsx'

const Stage = lazy(() => import('../scenes/Stage.tsx'))
const QrCode = lazy(() => import('./QrCode.tsx'))
const wraps = ['Cranberry', 'Evergreen', 'Gingerbread', 'Winter ivory', 'Mulled wine']
const colors = ['#b6515a', '#60967c', '#c79966', '#dbc99d', '#a76a83']
const emblems = [Gift, Bot, Bell, Snowflake]

function Timer({ deadline }: { deadline: number }) {
  const [seconds, set] = useState(0)
  const frozen = useWorkshop(s => s.restarting)
  useEffect(() => {
    if (frozen) return // the server froze every table clock for the restart, so the last value stays on screen
    const tick = () => set(Math.max(0, Math.ceil((deadline - serverNow()) / 1000)))
    tick()
    const timer = window.setInterval(tick, 180)
    return () => clearInterval(timer)
  }, [deadline, frozen])
  return <span className={'timer ' + (seconds <= 5 ? 'urgent' : '')}><Clock3 size={15}/>{seconds.toString().padStart(2, '0')}s</span>
}
// Visual stand-in for the rattle: one bar per impact, sized by its strength. Shown when sound is off or the visual-cue setting is on.
function ShakeMeter({ cue }: { cue: SoundCue }) {
  const impacts = useMemo(() => cue.acoustic ? planRattle(cue.acoustic, cue.intensity ?? .6).impacts : [], [cue])
  if (!impacts.length) return null
  return <span className="shake-meter" aria-hidden="true">{impacts.map((impact, i) => <i key={i} style={{ height: (14 + impact.gain * 86) + '%', animationDelay: impact.at + 's' }}/>)}</span>
}
function PlayerSeat({ player, you, active }: { player: PlayerView; you: boolean; active: boolean }) {
  const Emblem = emblems[player.seat]
  return <article className={'seat ' + (active ? 'taking-turn ' : '') + (you ? 'your-seat' : '')}>
    <div className={'seat-emblem seat-' + player.seat}><Emblem size={19} strokeWidth={1.55}/></div>
    <div className="seat-body"><div className="seat-name">{player.name}</div><div className="seat-status">{you ? 'You' : player.bot ? 'Bot' : player.assisted ? 'Away · Bot assist' : 'Connected'}</div></div>
    <div className="seat-score" aria-label={`${player.score} points`}>{player.score}</div>
  </article>
}
function BattleControls({ room, you, online }: { room: RoomView; you: string; online: boolean }) {
  const battle = room.battle!
  const marker = useRef<HTMLSpanElement>(null)
  const target = useRef<HTMLSpanElement>(null)
  const tension = useRef<HTMLSpanElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const lastBeat = useRef(-1)
  const participant = [battle.attacker, battle.defender].includes(you)
  const attacker = room.players.find(p => p.id === battle.attacker)?.name
  const defender = room.players.find(p => p.id === battle.defender)?.name
  function pull() {
    const elapsed = serverNow() - battle.start
    const beat = Math.floor(elapsed / BEAT_MS)
    if (!online || !participant || elapsed < 0 || serverNow() >= battle.end || lastBeat.current === beat) return
    lastBeat.current = beat
    connection.send({ type: 'BATTLE_INPUT', step: room.step, ts: pressStamp() })
    audio.play('pull')
  }
  useEffect(() => {
    let frame = 0
    let eased = 0
    const tick = () => {
      if (useWorkshop.getState().restarting) { frame = requestAnimationFrame(tick); return }
      const elapsed = Math.max(0, serverNow() - battle.start)
      const beat = Math.min(battle.targets.length - 1, Math.floor(elapsed / BEAT_MS))
      const phase = Math.min(1, (elapsed - beat * BEAT_MS) / BEAT_MS)
      eased += (live.tension - eased) * .22
      if (marker.current) marker.current.style.left = (markerPos(phase, battle.speeds?.[beat]) * 100) + '%'
      if (target.current) target.current.style.left = ((battle.targets[beat] - TARGET_WIDTH / 2) * 100) + '%'
      if (tension.current) tension.current.style.left = (50 - eased * 43) + '%'
      if (label.current) label.current.textContent = serverNow() < battle.start ? 'Get ready' : 'Beat ' + (beat + 1) + ' / ' + battle.targets.length
      if (action.current) action.current.disabled = !online || serverNow() < battle.start || serverNow() >= battle.end || lastBeat.current === beat
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !document.querySelector('dialog[open]') && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        if (participant) e.preventDefault()
        pull()
      }
    }
    window.addEventListener('keydown', key)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('keydown', key) }
  }, [battle.start, battle.end, room.step, participant, online])
  return <section className="battle-panel" aria-label="Tug of war">
    <div className="turn-kicker"><Swords size={15}/> Stealing battle</div><h2>Time your pull!</h2>
    <div className="tension-label"><span>{attacker}</span><span>{defender}</span></div>
    <div className="tension"><span ref={tension}/></div>
    <div className="beat" aria-hidden="true"><span className="target" ref={target}/><span className="marker" ref={marker}/></div>
    <div className="battle-actions"><span ref={label}>Get ready</span>{participant && <button ref={action} className="action primary" onClick={pull}>Pull <kbd>Space</kbd></button>}{!participant && <span>Watch the tug</span>}</div>
  </section>
}
function Reveal({ gift, who }: { gift: GiftView; who: string }) {
  const treasure = gift.treasure
  if (!treasure) return null
  return <div className={'reveal-card ' + (treasure.rarity === 'Heirloom' ? 'rare' : '')} role="status">
    <div className="turn-kicker"><Sparkles size={15}/>{who} unwrapped · {treasure.rarity}</div>
    <h2>{treasure.name}</h2><span className="value">{treasure.value > 0 ? '+' : ''}{treasure.value} points</span>
    <p>{treasure.model === 'coal' ? 'At least the fireplace is grateful.' : treasure.model === 'tin' ? 'One vintage container of absolutely nothing.' : 'One gift closer to a full haul.'}</p>
  </div>
}
function HeistBox({ room }: { room: RoomView }) {
  const [copied, setCopied] = useState(false)
  const heist = room.heist!
  const name = (id: string) => room.players.find(p => p.id === id)?.name ?? 'Someone'
  const link = room.replay ? new URL('/replay/?id=' + room.replay, location.origin).href : ''
  return <div className="heist-box">
    <div className="turn-kicker"><Sparkles size={15}/> Heist of the Match</div>
    <p><strong>{name(heist.attacker)}</strong> {heist.stolen ? 'stole' : 'went for'} <strong>{heist.gift}</strong> {heist.stolen ? 'from' : 'but'} {name(heist.defender)}{heist.stolen ? '' : ' held on'}.</p>
    <div className="results-actions">
      <button className="action secondary" onClick={() => saveCard({ attacker: name(heist.attacker), defender: name(heist.defender), gift: heist.gift, value: heist.value, stolen: heist.stolen, margin: heist.margin })}>Save card</button>
      {link && <button className="action secondary" onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true)).catch(() => setCopied(false)) }}>{copied ? 'Link copied' : 'Copy replay link'}</button>}
      {link && <a className="text-button" href={link}>Open replay</a>}
    </div>
  </div>
}
function Results({ room, you, again, leave }: { room: RoomView; you: string; again: () => void; leave: () => void }) {
  const replays = useWorkshop(s => s.features.replay)
  const ranked = [...room.players].sort((a, b) => b.score - a.score)
  const won = room.winners.includes(you)
  return <section className="results">
    <div className="results-inner">
      <div className="modal-icon"><Trophy size={26}/></div><Ornament/>
      <p className="turn-kicker">The exchange is complete</p>
      <h1>{room.winners.length > 1 ? 'Shared victory' : won ? 'You win the exchange!' : ranked[0].name + ' wins!'}</h1>
      <div className="podium" aria-label="Winner podium">{ranked.slice(0, 3).map((p, i) => <div key={p.id} className={'place place-' + i}><Crown size={i === 0 ? 28 : 19}/><strong>{p.name}</strong><span>{p.score} pts</span></div>)}</div>
      <ol className="rankings">{ranked.map((p, i) => <li key={p.id}><span className="placing">{ranked.findIndex(other => other.score === p.score) + 1}</span><div><strong>{p.name}{p.id === you ? ' · You' : p.bot ? ' · Bot' : ''}</strong><small>{p.inventory.map(g => g.name).join(' · ')}{p.steals > 0 ? ' · ' + p.steals + ' steals' : ''}</small></div><b>{ranked[i].score}</b></li>)}</ol>
      {replays && room.heist && <HeistBox room={room}/>}
      {room.events.filter(e => e.kind === 'steal' || e.kind === 'reaction').slice(-1).map((e, i) => <p className="highlight" key={i}>“{e.text}”</p>)}
      <div className="results-actions"><button className="action primary" onClick={again}>Play Again <ArrowRight size={17}/></button><button className="action secondary" onClick={leave}>Return to Workshop</button></div>
    </div>
  </section>
}
// The host can ask the workshop for a themed gift pack before the table starts. Everyone sees its state.
function ThemeBox({ room, host }: { room: RoomView; host: boolean }) {
  const [text, setText] = useState(room.theme?.text ?? '')
  const online = useWorkshop(s => s.status === 'online')
  const theme = room.theme
  return <div className="theme-box">
    {host && <form onSubmit={event => { event.preventDefault(); connection.send({ type: 'SET_THEME', theme: text.trim() }) }}>
      <label htmlFor="theme-input">Gift theme <small>Optional</small></label>
      <div><input id="theme-input" autoComplete="off" maxLength={40} placeholder="90s nostalgia" value={text} onChange={event => setText(event.target.value)}/><button className="action secondary" disabled={!online || theme?.status === 'pending'}>Set theme</button></div>
    </form>}
    {theme && <p className="theme-state" role="status">Theme: <strong>{theme.text}</strong> {theme.status === 'pending' ? 'The elves are wrapping the gifts…' : theme.status === 'ready' ? 'Ready.' : 'Using the classic gifts.'}</p>}
  </div>
}
function Lobby({ room, you, leave, spectator }: { room: RoomView; you: string; leave: () => void; spectator?: boolean }) {
  const [copied, setCopied] = useState(false)
  const privateRoom = room.mode === 'private'
  const host = you === room.host
  const online = useWorkshop(s => s.status === 'online')
  const themed = useWorkshop(s => s.features.themePacks)
  const showQr = useWorkshop(s => s.features.qr)
  const invitation = new URL(location.pathname, location.origin)
  invitation.searchParams.set('table', room.code)
  async function copy() {
    try { await navigator.clipboard.writeText(invitation.href); setCopied(true) }
    catch { setCopied(false); document.querySelector<HTMLInputElement>('.invite-link')?.select() }
  }
  return <section className="lobby">
    <div className="lobby-sheet">
      <div className="modal-icon">{privateRoom ? <LockKeyhole/> : <UserRound/>}</div>
      <p className="turn-kicker">{privateRoom ? 'Friends and invitations' : 'Public matchmaking'}</p>
      <h1>{privateRoom ? 'Private Table' : 'Finding your table'}</h1>
      <Ornament/>
      {spectator && <p className="theme-state" role="status">You are watching this table. The crowd controls open when the game starts.</p>}
      <p>{privateRoom ? 'Share your invitation. Bots will take the empty seats when the host starts.' : 'The table opens when it fills. Bots will take any remaining seats when the clock runs down.'}</p>
      {privateRoom && <div className="invitation"><div className="room-code" aria-label="Room code">{room.code}</div><input className="invite-link" aria-label="Invitation link" value={invitation.href} readOnly onFocus={e => e.currentTarget.select()}/><button className="action secondary" onClick={() => void copy()}>{copied ? <><Check size={16}/> Copied</> : 'Copy invitation'}</button></div>}
      {!privateRoom && room.deadline > 0 && <Timer deadline={room.deadline}/>}
      {privateRoom && showQr && <figure className="qr-figure"><Suspense fallback={<div className="qr-code qr-loading"/>}><QrCode value={invitation.href} label={'QR code that opens table ' + room.code}/></Suspense><figcaption>Scan to join from a phone</figcaption></figure>}
      {privateRoom && (themed || room.theme) && <ThemeBox room={room} host={host}/>}
      <div className="lobby-seats">{emblems.map((_, i) => room.players[i] ? <PlayerSeat key={i} player={room.players[i]} you={room.players[i].id === you} active={false}/> : <div className="empty-seat" key={i}><UserRound size={18}/> Open seat</div>)}</div>
      {privateRoom && host && <button className="action primary wide" disabled={!online} onClick={() => { audio.play('tap'); connection.send({ type: 'PLAYER_READY' }) }}>Start table <ArrowRight size={17}/></button>}
      {privateRoom && !host && <p role="status">Waiting for your host to start.</p>}
      <button className="text-button" onClick={leave}><ArrowLeft size={16}/> Back to the workshop</button>
    </div>
  </section>
}
export function Table({ room, you, destination, leave, again, open, spectator }: { room: RoomView; you: string; destination: string; leave: () => void; again: () => void; open: (type: 'help' | 'inspector') => void; spectator?: boolean }) {
  const [selected, select] = useState('')
  const [confirmLeave, setConfirmLeave] = useState(false)
  const status = useWorkshop(s => s.status)
  const error = useWorkshop(s => s.error)
  const clue = useWorkshop(s => s.clue)
  const clueTick = useWorkshop(s => s.clueTick)
  const settings = useWorkshop(s => s.settings)
  const canAct = ['turn', 'replacement'].includes(room.phase) && room.actor === you && status === 'online'
  const { shake, start, canShake } = useShaking(room, canAct, select)
  const features = useWorkshop(s => s.features)
  const phone = useWorkshop(s => s.motion)
  const phoneCapable = features.phoneShake && motionSupported() && touchDevice()
  const active = room.gifts.find(g => g.id === selected)
  const actor = room.players.find(p => p.id === room.actor)
  const yourSeat = room.players.find(p => p.id === you)
  const opening = room.gifts.find(g => g.id === room.reveal?.gift)
  const openPlayer = room.players.find(p => p.id === room.reveal?.player)
  const unspent = MAX_INSPECTIONS - room.inspected.length
  const canSteal = room.phase === 'turn' && canAct && active?.owner && active.owner !== you && active.contests < 2
  const heading = room.phase === 'round-end' ? 'Round one complete' : room.phase === 'replacement' ? (canAct ? 'Choose a replacement' : actor?.name + ' needs a replacement') : canAct ? 'Your turn' : actor?.name + '’s turn'
  const turnActive = ['turn', 'replacement', 'round-end'].includes(room.phase)
  usePhoneShake(intensity => {
    if (!canAct || !features.phoneShake) return
    const target = active && !active.owner ? active : room.gifts.find(g => g.id === room.inspected.at(-1))
    if (!target || !canShake(target)) return
    motion.x = motion.y = motion.rx = motion.ry = motion.oomph = 0
    motion.pulse = performance.now()
    motion.gift = target.id
    sendShake(room.step, target.id, intensity, (target.slot - 2) * .25)
  })
  useEffect(() => { select('') }, [room.round, room.phase])
  useEffect(() => {
    if (!error || status !== 'online') return
    const timer = window.setTimeout(() => useWorkshop.setState({ error: undefined }), 3700)
    return () => clearTimeout(timer)
  }, [error, status])
  const banter = room.events.findLast(event => event.kind === 'banter' && room.at - event.at < 7000)
  if (room.phase === 'lobby') return <Lobby room={room} you={you} leave={leave} spectator={spectator}/>
  if (room.phase === 'results') return <Results room={room} you={you} again={again} leave={leave}/>
  return <main className="table-screen">
    <div className="table-top">
      <div className="round"><span>Round</span><strong>{room.round} <i>/</i> 2</strong></div>
      <div className="seats">{room.players.map(p => <PlayerSeat key={p.id} player={p} you={you === p.id} active={p.id === room.actor || p.id === room.battle?.defender}/>)}</div>
    </div>
    {(spectator || features.crowd) && <CrowdMeter/>}
    {spectator && <CrowdPanel room={room}/>}
    {banter && <div className="banter" role="status" key={banter.at}>{banter.text}</div>}
    <section className="table-stage" aria-label="3D tabletop" aria-busy={status !== 'online'}>
      <Suspense fallback={<div className="stage-loading"><Gift/> Setting the table…</div>}><Stage room={room} active={selected} canAct={canAct} reduced={settings.reduced} quality={settings.graphics} destination={destination} onGrip={start} onSelect={g => select(g.id)}/></Suspense>
      <div className="stage-topline">
        {turnActive && <div className="turn-heading"><div><span className="turn-kicker">{room.phase === 'round-end' ? 'The next exchange' : canAct ? 'Your move' : 'At the table'}</span><h1>{heading}</h1></div><Timer deadline={room.deadline}/></div>}
        {room.phase === 'battle' && room.battle && <BattleControls key={room.step} room={room} you={you} online={status === 'online'}/>}
        {room.phase === 'reveal' && opening && openPlayer && <Reveal gift={opening} who={openPlayer.id === you ? 'You' : openPlayer.name}/>}
      </div>
      {(settings.visual || settings.muted || settings.effects === 0) && clue && clue.gift === selected && <div className="visual-clue" key={clueTick} role="status"><AudioLines size={18}/> {clue.clue}<ShakeMeter cue={clue}/></div>}
    </section>
    <section className="table-console" aria-label="Table controls">
      <div className="table-actions">
        <div className="gift-picker" aria-label="Presents">{room.gifts.map(g => <button key={g.id} aria-pressed={selected === g.id} className="gift-chip" style={{ '--gift-color': colors[g.style] } as React.CSSProperties}
          onPointerDown={event => start(g, event)} onClick={() => select(g.id)}><Gift size={16}/><span>{g.treasure?.name ?? wraps[g.style]}</span>{room.inspected.includes(g.id) && <AudioLines size={13} aria-label="Inspected"/>}</button>)}</div>
        {canAct && <div className="turn-controls">
          {!active && <span>{room.phase === 'turn' && room.gifts.some(g => g.owner && g.owner !== you && g.contests < 2) ? 'Shake a parcel or challenge a revealed gift.' : 'Hold and drag a present to listen, or choose a parcel below.'}</span>}
          {active && !active.owner && <><button className="action secondary" disabled={!canShake(active)} onClick={() => shake(active)}><Volume2 size={17}/> Shake</button><button className="action primary" onClick={() => connection.send({ type: 'SELECT_GIFT', step: room.step, gift: active.id })}><Gift size={17}/> Unwrap {wraps[active.style]}</button></>}
          {active?.owner && <button className="action primary" disabled={!canSteal} onClick={() => connection.send({ type: 'REQUEST_STEAL', step: room.step, gift: active.id })}><Swords size={17}/>{canSteal ? 'Try to steal' : active.contests >= 2 ? 'Gift locked' : 'Choose an unopened gift'}</button>}
          <span className="inspections">{unspent} {unspent === 1 ? 'inspection' : 'inspections'} left</span>
        </div>}
        {!canAct && room.phase !== 'battle' && <div className="table-event" role="status">{room.events.at(-1)?.text}</div>}
      </div>
      <aside className="inventory" hidden={spectator}><div><Tag size={15}/> Your haul <strong>{yourSeat?.score ?? 0} pts</strong></div>{yourSeat?.inventory.length ? yourSeat.inventory.map((g, i) => <span key={i}>{g.name}</span>) : <small>Destination · {destination}</small>}</aside>
    </section>
    <footer className="table-footer">
      <button className="text-button" onClick={() => setConfirmLeave(!confirmLeave)}><ArrowLeft size={15}/> {confirmLeave ? 'Stay at table' : 'Workshop'}</button>
      {confirmLeave && <button className="text-button leave-now" onClick={leave}>Leave table</button>}
      {phoneCapable && phone !== 'on' && <button className="text-button" onClick={() => void enablePhoneShake()}><Smartphone size={15}/> Enable phone shake</button>}
      {phoneCapable && phone === 'on' && <span className="phone-shake-state" role="status"><Smartphone size={14}/> Phone shake on</span>}
      {phoneCapable && (phone === 'denied' || phone === 'unsupported') && <span className="phone-shake-state" role="status">{phone === 'denied' ? 'Motion access was declined.' : 'No motion sensor found.'}</span>}
      <button className="text-button" onClick={() => open('help')}><CircleHelp size={15}/> Rules</button><button className="text-button" onClick={() => open('inspector')}><Radio size={15}/> Behind the Workshop</button>
    </footer>
    {error && status === 'online' && <div className="toast" role="alert">{error}</div>}
    {status !== 'online' && <div className="toast" role="status">{status === 'offline' ? error : 'Reconnecting to your seat…'}{status === 'offline' && <button className="text-button" onClick={() => connection.retry()}>Retry</button>}</div>}
  </main>
}
