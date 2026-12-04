import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Globe as GlobeIcon } from 'lucide-react'
import { FICTIONAL_CITIES, GLOBE_PATH, isGlobeEvent, type GlobeEvent, type GlobeMessage } from '../../shared/globe.ts'
import { useWorkshop } from '../store/workshop.ts'
import { createGlobe, qualityFor } from '../scenes/globeScene.ts'

const IDLE_MS = 8000
function parse(data: unknown): GlobeMessage | undefined {
  try {
    const message = JSON.parse(String(data)) as GlobeMessage
    if (message.v === 1 && message.type === 'GLOBE_EVENT' && isGlobeEvent(message.event)) return message
    if (message.v === 1 && message.type === 'GLOBE_SNAPSHOT' && Array.isArray(message.events)) return { ...message, events: message.events.filter(isGlobeEvent) }
  } catch { /* ignore malformed frames */ }
}
// The public wall. Bright arcs are real steals. Dim arcs between invented towns play while the workshop is quiet, so it is never empty.
export default function GlobePage() {
  const host = useRef<HTMLDivElement>(null)
  const reduced = useWorkshop(s => s.settings.reduced)
  const graphics = useWorkshop(s => s.settings.graphics)
  const [recent, setRecent] = useState<GlobeEvent[]>([])
  const [live, setLive] = useState(0)
  const [state, setState] = useState<'connecting' | 'live' | 'offline'>('connecting')
  const [webgl, setWebgl] = useState(true)
  useEffect(() => {
    let scene: ReturnType<typeof createGlobe> | undefined
    try { scene = createGlobe(host.current!, { reduced, quality: qualityFor(graphics) }) } catch { setWebgl(false) }
    let socket: WebSocket | undefined, retry = 0, closed = false, lastLive = 0, timer: number | undefined, ping: number | undefined
    const show = (event: GlobeEvent, bright: boolean) => {
      scene?.addArc(event.from, event.to, bright)
      if (bright) { lastLive = Date.now(); setLive(count => count + 1) }
      setRecent(list => [event, ...list].slice(0, 8))
    }
    const connect = () => {
      if (closed) return
      socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + GLOBE_PATH)
      socket.onopen = () => { retry = 0; setState('live') }
      socket.onmessage = ({ data }) => {
        const message = parse(data)
        if (message?.type === 'GLOBE_SNAPSHOT') message.events.slice(-10).forEach((event, i) => window.setTimeout(() => !closed && show(event, false), i * (reduced ? 0 : 260)))
        else if (message?.type === 'GLOBE_EVENT') show(message.event, true)
      }
      socket.onclose = () => { setState('offline'); if (!closed) timer = window.setTimeout(connect, Math.min(15_000, 1500 * 2 ** retry++) * (1 + Math.random() * .4)) }
      socket.onerror = () => socket?.close()
    }
    connect()
    ping = window.setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping') }, 15_000)
    const idle = window.setInterval(() => {
      if (Date.now() - lastLive < IDLE_MS) return
      const a = FICTIONAL_CITIES[Math.floor(Math.random() * FICTIONAL_CITIES.length)]
      let b = FICTIONAL_CITIES[Math.floor(Math.random() * FICTIONAL_CITIES.length)]
      if (b === a) b = FICTIONAL_CITIES[(FICTIONAL_CITIES.indexOf(a) + 5) % FICTIONAL_CITIES.length]
      show({ id: -1, ts: Date.now(), from: a, to: b }, false)
    }, 3500)
    return () => { closed = true; clearTimeout(timer); clearInterval(ping); clearInterval(idle); socket?.close(); scene?.dispose() }
  }, [reduced, graphics])
  return <main className="globe-page">
    <header className="globe-head">
      <a className="text-button" href="/"><ArrowLeft size={15}/> Play Rattle &amp; Steal</a>
      <h1><GlobeIcon size={20}/> Heist Globe</h1>
      <span className={'globe-state ' + state} role="status">{state === 'live' ? 'Live' : state === 'connecting' ? 'Connecting' : 'Reconnecting'} · {live} heists seen</span>
    </header>
    <div className="globe-stage" ref={host} role="img" aria-label="A globe with arcs showing where gifts are being stolen"/>
    {!webgl && <p className="globe-note" role="status">This browser cannot draw the globe. The list below still updates.</p>}
    <ul className="globe-list" aria-label="Recent heists">
      {recent.map((event, i) => <li key={event.id + ':' + i} className={event.id < 0 ? 'sample' : 'real'}>
        A gift left <strong>{event.from.label}</strong> for <strong>{event.to.label}</strong>{event.id < 0 ? ' (practice heist)' : ''}
      </li>)}
    </ul>
    <p className="globe-note">Bright arcs are live steals. Dim arcs are practice heists between invented towns while the workshop is quiet. Real places appear only for players who chose to share their country, and only as the country.</p>
  </main>
}
