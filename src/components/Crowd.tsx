import { useEffect, useState } from 'react'
import { Trophy, Users } from 'lucide-react'
import { BEAT_MS, type RoomView } from '../../shared/protocol.ts'
import { EMOTES, EMOTE_GAP_MS, EMOTE_GLYPH, type Emote } from '../../shared/crowd.ts'
import { connection, serverNow } from '../network/connection.ts'
import { useWorkshop } from '../store/workshop.ts'

const NAMES: Record<Emote, string> = { cheer: 'Cheer', gasp: 'Gasp', laugh: 'Laugh', fire: 'Fire', clap: 'Clap', heart: 'Heart', snow: 'Snow', bell: 'Bell' }
// Crowd energy rises with emotes and fades on its own. It is shown to everyone at the table.
export function CrowdMeter() {
  const crowd = useWorkshop(s => s.crowd)
  const [stamp, setStamp] = useState({ energy: 0, at: performance.now() })
  const [, tick] = useState(0)
  useEffect(() => { setStamp({ energy: crowd.energy, at: performance.now() }) }, [crowd.energy])
  useEffect(() => { const timer = setInterval(() => tick(n => n + 1), 400); return () => clearInterval(timer) }, [])
  const level = stamp.energy * .5 ** ((performance.now() - stamp.at) / 2500)
  if (!crowd.fans && level < .02) return null
  return <div className="crowd-meter" role="status" aria-label={`Crowd energy ${Math.round(level * 100)} percent, ${crowd.fans} watching`}>
    <Users size={14}/> {crowd.fans} watching <span className="meter"><i style={{ width: Math.round(level * 100) + '%' }}/></span>
  </div>
}
// Controls for a spectator: eight emotes, a prediction before each tug, and the fans' leaderboard. None of it reaches the game.
export function CrowdPanel({ room }: { room: RoomView }) {
  const crowd = useWorkshop(s => s.crowd)
  const watching = useWorkshop(s => s.watching)
  const online = useWorkshop(s => s.status === 'online')
  const [cool, setCool] = useState(false)
  const [, tick] = useState(0)
  useEffect(() => { const timer = setInterval(() => tick(n => n + 1), 200); return () => clearInterval(timer) }, [])
  const open = room.phase === 'battle' && !!room.battle && serverNow() < room.battle.start + BEAT_MS
  const picked = crowd.picked?.step === room.step ? crowd.picked.side : undefined
  const names = (id: string) => room.players.find(p => p.id === id)?.name ?? 'Someone'
  function emote(kind: Emote) {
    if (cool || !online) return
    setCool(true)
    window.setTimeout(() => setCool(false), EMOTE_GAP_MS + 30)
    connection.send({ type: 'EMOTE', emote: kind })
  }
  function predict(side: 'attacker' | 'defender') {
    connection.send({ type: 'PREDICT', step: room.step, side })
    useWorkshop.setState({ crowd: { ...crowd, picked: { step: room.step, side }, result: undefined } })
  }
  return <section className="crowd-panel" aria-label="Crowd">
    <p className="turn-kicker"><Users size={14}/> You are in the crowd{watching ? ' as ' + watching.name : ''}. Watching only: nothing you do changes the game.</p>
    <div className="emotes" role="group" aria-label="Emotes">
      {EMOTES.map(kind => <button key={kind} className="emote" disabled={cool || !online} onClick={() => emote(kind)} aria-label={NAMES[kind]} title={NAMES[kind]}>{EMOTE_GLYPH[kind]}</button>)}
    </div>
    {room.phase === 'battle' && room.battle && <div className="predict" role="group" aria-label="Predict the tug">
      <span>{open ? 'Who wins this tug?' : picked ? 'Prediction locked in.' : 'Predictions closed for this tug.'}</span>
      <button className="action secondary" aria-pressed={picked === 'attacker'} disabled={!open || !online} onClick={() => predict('attacker')}>{names(room.battle.attacker)} steals</button>
      <button className="action secondary" aria-pressed={picked === 'defender'} disabled={!open || !online} onClick={() => predict('defender')}>{names(room.battle.defender)} holds</button>
    </div>}
    {crowd.result && <p className="predict-result" role="status">{crowd.result.correct ? `Correct! +${crowd.result.gained} points.` : 'Not this time.'}</p>}
    <div className="board" aria-label="Fan leaderboard"><strong><Trophy size={14}/> Fans</strong>
      <ol>{crowd.board.length ? crowd.board.map((row, i) => <li key={i}>{row.name} <b>{row.points}</b></li>) : <li>No points yet</li>}</ol>
      <small>Your points: {crowd.points}</small>
    </div>
  </section>
}
