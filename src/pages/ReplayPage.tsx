import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Pause, Play, Sparkles, StepForward } from 'lucide-react'
import { heistOfTheMatch, isReplayRecord, type ReplayEntry, type ReplayRecord } from '../../shared/replay.ts'
import { drawHeistCard, saveCard, type HeistCard } from '../game/heistCard.ts'
import { useWorkshop } from '../store/workshop.ts'

export function cardFor(record: ReplayRecord): HeistCard | undefined {
  const heist = heistOfTheMatch(record)
  if (!heist) return
  const name = (id: string) => record.players.find(p => p.id === id)?.name ?? 'Someone'
  return { attacker: name(heist.attacker), defender: name(heist.defender), gift: heist.gift.name, value: heist.gift.value, stolen: heist.stolen, margin: heist.margin }
}
const sum = (forces: number[] = []) => forces.reduce((total, force) => total + (force || 0), 0)
// A read-only timeline of a finished match, built from the public facts the server stored. It is not a re-simulation.
export default function ReplayPage({ id }: { id: string }) {
  const [record, setRecord] = useState<ReplayRecord | 'missing' | undefined>()
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const reduced = useWorkshop(s => s.settings.reduced)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/replay/' + encodeURIComponent(id), { signal: controller.signal })
      .then(async response => { const body = response.ok ? await response.json() : undefined; setRecord(isReplayRecord(body) ? body : 'missing') })
      .catch(() => { if (!controller.signal.aborted) setRecord('missing') })
    return () => controller.abort()
  }, [id])
  const data = typeof record === 'object' ? record : undefined
  const card = useMemo(() => data && cardFor(data), [data])
  useEffect(() => { if (card && canvas.current) drawHeistCard(canvas.current, card) }, [card])
  useEffect(() => {
    if (!playing || !data) return
    const timer = window.setInterval(() => setStep(n => { if (n >= data.timeline.length) { setPlaying(false); return n } return n + 1 }), reduced ? 700 : 1400)
    return () => clearInterval(timer)
  }, [playing, data, reduced])
  if (record === undefined) return <main className="replay-page"><p role="status">Finding the replay…</p></main>
  if (record === 'missing' || !data) return <main className="replay-page"><a className="text-button" href="/"><ArrowLeft size={15}/> Play Rattle &amp; Steal</a><h1>Replay not found</h1><p role="status">This replay does not exist or has expired.</p></main>
  const name = (playerId: string) => data.players.find(p => p.id === playerId)?.name ?? 'Someone'
  const shown = data.timeline.slice(0, step)
  const line = (entry: ReplayEntry) => entry.t === 'round' ? `Round ${entry.round} begins.`
    : entry.t === 'reveal' ? `${name(entry.player)} unwrapped ${entry.gift.name} (${entry.gift.value} points).`
      : entry.winner === entry.attacker ? `${name(entry.attacker)} stole ${entry.gift.name} from ${name(entry.defender)}.` : `${name(entry.defender)} held on to ${entry.gift.name} against ${name(entry.attacker)}.`
  return <main className="replay-page">
    <header className="globe-head"><a className="text-button" href="/"><ArrowLeft size={15}/> Play Rattle &amp; Steal</a><h1>Match replay</h1><span className="globe-state live">{data.mode} table</span></header>
    <section className="replay-grid">
      <div>
        <h2>Final haul</h2>
        <ol className="rankings">{[...data.players].sort((a, b) => b.score - a.score).map(player => <li key={player.id}><span className="placing">{data.winners.includes(player.id) ? '★' : ''}</span><div><strong>{player.name}{player.bot ? ' · Bot' : ''}</strong><small>{player.inventory.map(g => g.name).join(' · ')}</small></div><b>{player.score}</b></li>)}</ol>
        <div className="replay-controls">
          <button className="action secondary" onClick={() => { if (step >= data.timeline.length) setStep(0); setPlaying(p => !p) }}>{playing ? <><Pause size={16}/> Pause</> : <><Play size={16}/> Play</>}</button>
          <button className="action secondary" onClick={() => { setPlaying(false); setStep(n => Math.min(data.timeline.length, n + 1)) }} disabled={step >= data.timeline.length}><StepForward size={16}/> Next</button>
          <span>{step} / {data.timeline.length}</span>
        </div>
        <ol className="replay-timeline" aria-label="Match timeline">
          {shown.map((entry, i) => <li key={i} className={entry.t}>
            {line(entry)}
            {entry.t === 'battle' && <span className="tug" aria-label={`Pull strength ${sum(entry.forces[entry.attacker]).toFixed(1)} against ${sum(entry.forces[entry.defender]).toFixed(1)}`}>
              <i style={{ width: 100 * sum(entry.forces[entry.attacker]) / Math.max(.1, sum(entry.forces[entry.attacker]) + sum(entry.forces[entry.defender])) + '%' }}/>
            </span>}
          </li>)}
        </ol>
      </div>
      <div>
        <h2><Sparkles size={16}/> Heist of the Match</h2>
        {card ? <>
          <canvas ref={canvas} className="heist-canvas" role="img" aria-label={`${card.attacker} ${card.stolen ? 'stole' : 'tried to steal'} ${card.gift}`}/>
          <button className="action primary" onClick={() => saveCard(card)}>Save card</button>
        </> : <p>No steals happened in this match.</p>}
      </div>
    </section>
  </main>
}
