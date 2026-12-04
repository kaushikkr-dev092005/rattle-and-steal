import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AudioLines, Cable, CircleHelp, Clock3, Fingerprint, Gift, Hand, Info, Radio, Settings2, Volume2, VolumeX, X } from 'lucide-react'
import type { Metrics } from '../../shared/protocol.ts'
import { audio } from '../audio/engine.ts'
import { useWorkshop, type Graphics } from '../store/workshop.ts'

export function Ornament({ className = '' }: { className?: string }) {
  return <div className={'ornament ' + className} aria-hidden="true"><i/><span>✦</span><b>❖</b><span>✦</span><i/></div>
}
export function Mark() { return <span className="mark" aria-hidden="true"><Gift size={17} strokeWidth={1.6}/></span> }
export function Toolbar({ onOpen }: { onOpen: (type: 'help' | 'settings' | 'inspector') => void }) {
  const muted = useWorkshop(s => s.settings.muted)
  const settings = useWorkshop(s => s.setSettings)
  const status = useWorkshop(s => s.status)
  return <header className="toolbar">
    <span className="wordmark"><Mark/><span>Rattle <i>&amp;</i> Steal</span></span>
    <div className="toolbar-buttons">
      {status !== 'idle' && <span className={'connection ' + status} role="status"><i/>{status === 'online' ? 'Connected' : status === 'offline' ? 'Offline' : 'Connecting'}</span>}
      <button className="icon-button" aria-label={muted ? 'Unmute audio' : 'Mute audio'} title={muted ? 'Unmute audio' : 'Mute audio'} onClick={() => { audio.unlock(); settings({ muted: !muted }); if (muted) audio.play('tap') }}>{muted ? <VolumeX size={18}/> : <Volume2 size={18}/>}</button>
      <button className="icon-button" aria-label="Settings" title="Settings" onClick={() => onOpen('settings')}><Settings2 size={18}/></button>
    </div>
  </header>
}
export function Dialog({ title, subtitle, children, onClose, icon }: { title: string; subtitle?: string; children: ReactNode; onClose: () => void; icon: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal(); return () => dialog.current?.close() }, [])
  return <dialog className="modal" ref={dialog} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }} aria-labelledby="modal-title">
    <section className="modal-inner"><button className="icon-button close" onClick={onClose} aria-label="Close"><X size={19}/></button>
      <div className="modal-icon">{icon}</div>
      <h2 id="modal-title">{title}</h2>{subtitle && <p className="modal-subtitle">{subtitle}</p>}
      <Ornament/>{children}
    </section>
  </dialog>
}
export function HowTo({ onClose }: { onClose: () => void }) {
  return <Dialog title="How to Play" subtitle="Two rounds. Four seats. One very good gift would help." onClose={onClose} icon={<CircleHelp/>}>
    <div className="rules">
      <article><Hand/><div><h3>Shake two presents</h3><p>Hold and drag a box to hear its contents. Tap Shake for an accessible clue on a selected present.</p></div></article>
      <article><Gift/><div><h3>Unwrap or steal</h3><p>Open a gift, or challenge someone for their revealed gift. A gift can be contested twice each round.</p></div></article>
      <article><Clock3/><div><h3>Time your pull</h3><p>During a steal, press Space or tap Pull as the marker crosses the gold zone. Whoever loses takes an unopened gift.</p></div></article>
      <article><Info/><div><h3>Count the haul</h3><p>You keep one gift from each round. The highest combined value wins, and tied players share the win.</p></div></article>
    </div><button className="action primary wide" onClick={onClose}>Back to the workshop</button>
  </Dialog>
}
export function Settings({ onClose }: { onClose: () => void }) {
  const s = useWorkshop(state => state.settings)
  const set = useWorkshop(state => state.setSettings)
  return <Dialog title="Settings" onClose={onClose} icon={<Settings2/>}>
    <div className="settings">
      <label className="setting"><span>Nickname <small>Optional</small></span><input value={s.name} maxLength={22} placeholder="Random workshop name" onChange={e => set({ name: e.target.value })}/></label>
      {(['music', 'ambience', 'effects'] as const).map(key => <label className="setting slider" key={key}><span>{key}<small>{Math.round(s[key] * 100)}%</small></span><input aria-label={key} type="range" min="0" max="1" step=".01" value={s[key]} onChange={e => { audio.unlock(); set({ [key]: +e.target.value }) }}/></label>)}
      <label className="setting"><span>Graphics</span><select value={s.graphics} onChange={e => set({ graphics: e.target.value as Graphics })}>{['Auto', 'Low', 'Medium', 'High'].map(q => <option key={q}>{q}</option>)}</select></label>
      <label className="toggle"><input type="checkbox" checked={s.visual} onChange={e => set({ visual: e.target.checked })}/><span>Always show visual sound clues</span></label>
      <label className="toggle"><input type="checkbox" checked={s.haptics && !s.reduced} disabled={s.reduced} onChange={e => set({ haptics: e.target.checked })}/><span>Vibrate phones when a gift rattles <small>Off while reduced motion is on.</small></span></label>
      <label className="toggle"><input type="checkbox" checked={s.reduced} onChange={e => set({ reduced: e.target.checked })}/><span>Reduce motion</span></label>
      <label className="toggle"><input type="checkbox" checked={s.location} onChange={e => set({ location: e.target.checked })}/><span>Use my approximate city or country on my private gift tag <small>Applies to the next table.</small></span></label>
    </div>
  </Dialog>
}
export function Inspector({ onClose }: { onClose: () => void }) {
  const latency = useWorkshop(s => s.latency)
  const status = useWorkshop(s => s.status)
  const room = useWorkshop(s => s.room)
  const [metrics, setMetrics] = useState<Metrics>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function get() {
      try {
        const result = await fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
        if (!result.ok) throw new Error()
        setMetrics(await result.json()); setFailed(false)
      } catch { if (!controller.signal.aborted) setFailed(true) }
    }
    void get()
    const timer = setInterval(() => void get(), 3000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [])
  const entries = metrics ? [
    ['Uptime', Math.floor(metrics.uptime / 1000) + ' s'], ['Active rooms', metrics.rooms + ' / ' + metrics.capacity],
    ['WebSockets', metrics.sockets], ['Connected players', metrics.players], ['Active battles', metrics.battles],
    ['Battle updates per second', metrics.tickHz], ['Mean event loop delay', metrics.eventLoopMs + ' ms'],
    ['Event loop utilization', metrics.eventLoopUse + '%'], ['Node heap in use', metrics.heapMb + ' MB'],
    ['Pending writes', metrics.pending], ['Reconnections', metrics.reconnects], ['Snapshots', metrics.persistence],
  ] : []
  return <Dialog title="Behind the Workshop" subtitle="A look at the server running your table." icon={<Radio/>} onClose={onClose}>
    <dl className="metrics"><div><dt>Your seat</dt><dd>{status === 'online' ? 'Connected' : 'No live seat'}</dd></div><div><dt>Your latency</dt><dd>{status === 'online' && latency !== undefined ? latency + ' ms' : '—'}</dd></div>{entries.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    {failed && <p role="status">Server metrics are temporarily unavailable.</p>}
    <div className="inspector-copy"><p><Cable size={16}/> Native WebSockets carry turn updates and live tug-of-war tension.</p><p><AudioLines size={16}/> A long-lived Netlify Server process runs the rooms, bots and match clocks.</p><p><Fingerprint size={16}/> The server holds gift identities until reveal. Lifecycle hooks checkpoint rooms for recovery.</p></div>
    {room && <div className="inspector-events"><h3>Recent table events</h3>{room.events.slice(-5).reverse().map((event, i) => <p key={i}>{event.text}</p>)}</div>}
  </Dialog>
}
