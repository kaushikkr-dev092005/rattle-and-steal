import { useEffect, useRef } from 'react'
import type { GiftView, RoomView } from '../../shared/protocol.ts'
import { MAX_INSPECTIONS } from '../../shared/protocol.ts'
import { live, connection } from '../network/connection.ts'
import { audio } from '../audio/engine.ts'

let shakeSeq = 0
// Every shake source (pointer drag, the Shake button and phone motion) goes through this one intent path.
export function sendShake(step: number, gift: string, intensity: number, pan: number) {
  connection.send({ type: 'SHAKE_GIFT', step, gift, intensity: Math.round(Math.max(0, Math.min(1, intensity)) * 100) / 100, pan: Math.max(-1, Math.min(1, pan)), seq: shakeSeq++ })
}
export const motion = { gift: '', x: 0, y: 0, rx: 0, ry: 0, oomph: 0, inertia: .5, pulse: 0 }
export function useShaking(room: RoomView, canAct: boolean, select: (id: string) => void) {
  const held = useRef<{ id: string; pointer: number; startX: number; startY: number; x: number; y: number; last: number; vx: number; vy: number; cue: number; step: number } | undefined>(undefined)
  const current = useRef({ room, canAct })
  current.current = { room, canAct }
  const canShake = (gift: GiftView) => canAct && !gift.owner && (room.inspected.length < MAX_INSPECTIONS || room.inspected.includes(gift.id))
  function shake(gift: GiftView) {
    select(gift.id)
    if (!canShake(gift)) return
    audio.unlock()
    motion.x = motion.y = motion.rx = motion.ry = motion.oomph = 0
    motion.pulse = performance.now()
    motion.gift = gift.id
    sendShake(room.step, gift.id, .66, (gift.slot - 2) * .25)
  }
  function start(gift: GiftView, e: { pointerId: number; clientX: number; clientY: number; button: number }) {
    if (e.button !== 0) return
    select(gift.id)
    if (!canShake(gift)) return
    audio.unlock()
    audio.play('up')
    live.inertia = .5
    motion.gift = gift.id
    motion.pulse = 0
    motion.x = motion.y = motion.rx = motion.ry = motion.oomph = 0
    held.current = { id: gift.id, pointer: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, last: performance.now(), vx: 0, vy: 0, cue: 0, step: room.step }
    connection.send({ type: 'INSPECT_GIFT', step: room.step, gift: gift.id })
  }
  useEffect(() => {
    const stop = (e?: PointerEvent) => {
      if (e && held.current?.pointer !== e.pointerId) return
      if (!held.current) return
      held.current = undefined
      motion.gift = ''
      audio.play('down')
    }
    const move = (e: PointerEvent) => {
      const grip = held.current
      if (!grip || grip.pointer !== e.pointerId) return
      if (!current.current.canAct || grip.step !== current.current.room.step) { stop(); return }
      const time = performance.now()
      const dt = Math.max(5, time - grip.last)
      const vx = (e.clientX - grip.x) / dt
      const vy = (e.clientY - grip.y) / dt
      const velocity = Math.hypot(vx, vy)
      const acceleration = Math.hypot(vx - grip.vx, vy - grip.vy)
      const reversed = grip.vx * vx + grip.vy * vy < -.026
      const x = (e.clientX - grip.startX) / 115
      const y = (e.clientY - grip.startY) / 160
      motion.x = Math.max(-1.25, Math.min(1.25, x))
      motion.y = Math.max(-.68, Math.min(.72, -y))
      motion.rx = Math.max(-.42, Math.min(.42, vy * .21))
      motion.ry = Math.max(-.64, Math.min(.64, vx * .23))
      motion.oomph = Math.min(1, velocity * .32)
      if (time - grip.cue > 136 && (velocity > .32 || (reversed && acceleration > .26))) {
        grip.cue = time
        sendShake(grip.step, grip.id, Math.min(1, velocity * .39 + acceleration * .15), x)
      }
      grip.last = time; grip.x = e.clientX; grip.y = e.clientY; grip.vx = vx; grip.vy = vy
    }
    const blur = () => stop()
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop); window.addEventListener('blur', blur)
    return () => {
      stop(); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); window.removeEventListener('blur', blur)
    }
  }, [])
  useEffect(() => {
    held.current = undefined
    motion.gift = ''
  }, [room.step])
  return { shake, start, canShake }
}
