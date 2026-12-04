import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { ArrowRight, CircleHelp, Eye, Gift, Globe, LockKeyhole, Radio, Sparkles, Users } from 'lucide-react'
import '@fontsource-variable/cinzel/wght.css'
import '@fontsource-variable/cormorant-garamond/wght.css'
import '@fontsource-variable/cormorant-garamond/wght-italic.css'
import '@fontsource-variable/dm-sans/wght.css'
import './styles/workshop.css'
import type { Mode } from '../shared/protocol.ts'
import { audio } from './audio/engine.ts'
import { connection, live } from './network/connection.ts'
import { compensation } from '../shared/clock.ts'
import { useWorkshop } from './store/workshop.ts'
import { Dialog, HowTo, Inspector, Ornament, Settings, Toolbar } from './components/Overlays.tsx'
import { Table } from './components/Table.tsx'
import { TitleScene } from './scenes/TitleScene.tsx'

const GlobePage = lazy(() => import('./pages/GlobePage.tsx'))
const ReplayPage = lazy(() => import('./pages/ReplayPage.tsx'))
type Overlay = 'help' | 'settings' | 'inspector' | 'private' | 'watch'
const motes = Array.from({ length: 23 }, (_, i) => ({
  x: 38 + ((i * 23) % 64), y: (i * 37) % 100, size: i % 6 === 0 ? 4 : i % 2 === 0 ? 3 : 2, duration: 7 + (i % 9), offset: -(i * 1.313),
}))
function Particles() {
  return <div className="motes" aria-hidden="true">{motes.map((m, i) => <i key={i} style={{ left: m.x + '%', top: m.y + '%', width: m.size, height: m.size, '--pace': m.duration + 's', '--offset': m.offset + 's' } as React.CSSProperties}/>)}</div>
}
function Menu({ enter, open }: { enter: (mode: Mode) => void; open: (overlay: Overlay) => void }) {
  const hero = useRef<HTMLDivElement>(null)
  const view = useRef<{ x: number; y: number; refresh?: () => void }>({ x: 0, y: 0 })
  const reduced = useWorkshop(s => s.settings.reduced)
  function parallax(e: PointerEvent) {
    if (reduced || e.pointerType !== 'mouse') return
    const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5
    if (view.current.refresh) {
      view.current.x = x; view.current.y = y
      view.current.refresh()
    } else {
      hero.current?.style.setProperty('--drift-x', (x * 10).toFixed(1) + 'px')
      hero.current?.style.setProperty('--drift-y', (y * 7).toFixed(1) + 'px')
    }
  }
  return <main className="menu-screen" onPointerMove={parallax}>
    <div className="menu-art" ref={hero}><TitleScene view={view}/></div><div className="menu-shade"/><Particles/>
    <section className="menu-content" aria-label="Main menu">
      <p className="menu-kicker"><span>✦</span> A White Elephant Game <span>✦</span></p>
      <h1 className="game-title" aria-label="Rattle and Steal"><span>Rattle</span><span className="last-title"><i>&amp;</i> Steal</span></h1>
      <Ornament className="title-rule"/>
      <p className="tagline">Shake it. Guess it. Steal it.</p>
      <div className="menu-actions">
        <button className="action primary quick-action" onClick={() => enter('quick')}><Gift size={24} strokeWidth={1.65}/><span><strong>Quick Table</strong><small>Solo with three bots</small></span><ArrowRight className="menu-arrow" size={19}/></button>
        <button className="action menu-secondary" onClick={() => enter('public')}><Globe size={20} strokeWidth={1.65}/><span>Play Online</span><ArrowRight className="menu-arrow" size={16}/></button>
        <button className="action menu-secondary" onClick={() => open('private')}><LockKeyhole size={19} strokeWidth={1.65}/><span>Create Private Table</span><ArrowRight className="menu-arrow" size={16}/></button>
      </div>
      <button className="text-button how" onClick={() => open('help')}><CircleHelp size={16}/> How to Play</button>
      <button className="text-button how" onClick={() => open('watch')}><Eye size={16}/> Watch a table</button>
    </section>
    <footer className="menu-footer"><div><span><Users size={14}/> 1–4 Players</span><i/><span><Sparkles size={14}/> Holiday Party Game</span></div><span className="footer-links"><a className="text-button" href="/globe"><Globe size={15}/> Heist Globe</a><button className="text-button" onClick={() => open('inspector')}><Radio size={15}/> Behind the Workshop <ArrowRight size={13}/></button></span></footer>
  </main>
}
function PrivateMenu({ invitation, enter, close }: { invitation: string; enter: (mode: Mode, code?: string) => void; close: () => void }) {
  const [code, setCode] = useState(invitation)
  const join = (event: FormEvent) => { event.preventDefault(); if (code.length === 5) enter('private', code) }
  return <Dialog title="Private Table" subtitle="Gather your own crew for the exchange." onClose={close} icon={<LockKeyhole/>}>
    {!invitation && <button className="action primary wide" onClick={() => enter('private')}><Gift size={18}/> Create a table <ArrowRight size={16}/></button>}
    <form className="join-form" onSubmit={join}><label htmlFor="room-code">Have an invitation code?</label><div><input id="room-code" autoComplete="off" maxLength={5} required pattern="[A-Z0-9]{5}" placeholder="5 characters" value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}/><button className="action secondary" disabled={code.length !== 5}>Join table</button></div></form>
  </Dialog>
}
// ?debug=1 shows the clock-sync estimate that latency-fair tug-of-war uses.
function DebugOverlay() {
  const [, tick] = useState(0)
  const fair = useWorkshop(s => s.features.fairTug)
  useEffect(() => { const timer = setInterval(() => tick(n => n + 1), 500); return () => clearInterval(timer) }, [])
  return <aside className="debug-overlay" aria-label="Network debug">
    <strong>Clock sync</strong>
    <span>fair tug {fair ? 'on' : 'off'}</span>
    <span>rtt {live.rtt.toFixed(1)} ms</span>
    <span>offset {live.clockOffset.toFixed(1)} ms</span>
    <span>jitter {live.jitter.toFixed(1)} ms</span>
    <span>compensation {compensation(live.rtt, 150).toFixed(1)} ms</span>
    <span>samples {live.samples}</span>
  </aside>
}
type Listing = { code: string; phase: string; round: number; players: number; fans: number }
function WatchMenu({ watch, close }: { watch: (code: string) => void; close: () => void }) {
  const [tables, setTables] = useState<Listing[] | undefined>()
  const [code, setCode] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/tables', { signal: controller.signal, cache: 'no-store' }).then(r => r.json()).then(body => setTables(Array.isArray(body.tables) ? body.tables : [])).catch(() => { if (!controller.signal.aborted) setTables([]) })
    return () => controller.abort()
  }, [])
  return <Dialog title="Watch a table" subtitle="Join the crowd. You can cheer and predict tugs, but you cannot change the game." onClose={close} icon={<Eye/>}>
    <div className="watch-list" aria-live="polite">
      {tables === undefined && <p>Looking for live tables&hellip;</p>}
      {tables?.length === 0 && <p>No public tables are live right now. Start one with Play Online, or enter a code below.</p>}
      {tables?.map(table => <div key={table.code} className="watch-row"><span><strong>{table.code}</strong> &middot; {table.phase === 'lobby' ? 'gathering' : 'round ' + table.round} &middot; {table.players} playing &middot; {table.fans} watching</span><button className="action secondary" onClick={() => watch(table.code)}>Watch</button></div>)}
    </div>
    <form className="join-form" onSubmit={event => { event.preventDefault(); if (code.length === 5) watch(code) }}><label htmlFor="watch-code">Have a table code?</label><div><input id="watch-code" autoComplete="off" maxLength={5} placeholder="5 characters" value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}/><button className="action secondary" disabled={code.length !== 5}>Watch</button></div></form>
  </Dialog>
}
const readSessionKey = () => { try { return sessionStorage.getItem('rattle-seat-v1') } catch { return null } }
function App() {
  const invite = new URLSearchParams(location.search).get('table')?.toUpperCase() || ''
  const [overlay, setOverlay] = useState<Overlay | undefined>(/^[A-Z0-9]{5}$/.test(invite) ? 'private' : undefined)
  const room = useWorkshop(s => s.room)
  const session = useWorkshop(s => s.session)
  const status = useWorkshop(s => s.status)
  const settings = useWorkshop(s => s.settings)
  const error = useWorkshop(s => s.error)
  const restarting = useWorkshop(s => s.restarting)
  const watching = useWorkshop(s => s.watching)
  useEffect(() => {
    connection.restore()
    const code = new URLSearchParams(location.search).get('watch')?.toUpperCase()
    if (code && /^[A-Z0-9]{5}$/.test(code) && !readSessionKey()) connection.watch(code)
  }, [])
  useEffect(() => { document.documentElement.dataset.motion = settings.reduced ? 'reduced' : 'full' }, [settings.reduced])
  function open(type: Overlay) { audio.unlock(); audio.play('tap'); setOverlay(type) }
  function enter(mode: Mode, code?: string) {
    audio.unlock()
    audio.play('tap')
    setOverlay(undefined)
    connection.join({ type: 'JOIN_ROOM', mode, code, name: settings.name || undefined, location: settings.location })
  }
  function leave() {
    audio.play('tap'); connection.leave(); setOverlay(undefined)
    if (location.search) history.replaceState(null, '', location.pathname)
  }
  const close = () => setOverlay(undefined)
  const waiting = !room && !['idle', 'online'].includes(status)
  const debug = new URLSearchParams(location.search).get('debug') === '1'
  return <div className={'game ' + (room ? 'playing' : 'menu')}>
    {debug && <DebugOverlay/>}
    {restarting && status !== 'online' && <div className="restart-banner" role="status"><Gift size={16}/> Santa's elves are swapping the server&hellip; your table is saved.</div>}
    {room && <div className="table-backdrop"/>}
    <Toolbar onOpen={open}/>
    {room && (session || watching) ? <Table room={room} you={session?.player ?? ''} destination={session?.destination ?? ''} spectator={!session} leave={leave} again={() => session ? enter(room.mode) : leave()} open={open}/> : <Menu enter={enter} open={open}/>}
    {waiting && <Dialog title={status === 'offline' ? 'Connection interrupted' : status === 'retrying' ? 'Reconnecting to the workshop…' : 'Waking up the workshop…'} onClose={leave} icon={<Gift/>}>
      <div className="connection-dialog" role="status">{status === 'dialing' ? 'Opening a WebSocket to the workshop.' : status === 'joining' ? 'Connected. The server is preparing your seat.' : status === 'retrying' ? 'Trying the server again.' : error}</div>
      {status === 'offline' && connection.canRetry() && <button className="action primary wide" onClick={() => connection.retry()}>Retry connection</button>}
      <button className="text-button" onClick={leave}>Return to workshop</button>
    </Dialog>}
    {!waiting && overlay === 'help' && <HowTo onClose={close}/>}
    {!waiting && overlay === 'watch' && <WatchMenu close={close} watch={code => { setOverlay(undefined); connection.watch(code) }}/>}
    {!waiting && overlay === 'settings' && <Settings onClose={close}/>}
    {!waiting && overlay === 'inspector' && <Inspector onClose={close}/>}
    {!room && !waiting && overlay === 'private' && <PrivateMenu invitation={invite} enter={enter} close={close}/>}
  </div>
}
// /globe and /replay/:id are read-only pages and are loaded on demand. Everything else is the game.
function Root() {
  const reduced = useWorkshop(s => s.settings.reduced)
  useEffect(() => { document.documentElement.dataset.motion = reduced ? 'reduced' : 'full' }, [reduced])
  const path = location.pathname.replace(/\/+$/, '')
  const replay = /^\/replay\/([A-Za-z0-9_-]{1,64})$/.exec(path) ?? (path === '/replay' ? /^([A-Za-z0-9_-]{1,64})$/.exec(new URLSearchParams(location.search).get('id') ?? '') : null)
  if (path === '/globe') return <Suspense fallback={<main className="replay-page"><p role="status">Warming up the globe…</p></main>}><GlobePage/></Suspense>
  if (replay) return <Suspense fallback={<main className="replay-page"><p role="status">Finding the replay…</p></main>}><ReplayPage id={replay[1]}/></Suspense>
  return <App/>
}
createRoot(document.getElementById('root')!).render(<Root/>)
