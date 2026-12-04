import { useEffect, useRef } from 'react'
import type { SoundCue } from '../../shared/protocol.ts'
import { hapticPattern, planRattle } from '../audio/rattle.ts'
import { ShakeDetector } from './shakeDetector.ts'
import { useWorkshop } from '../store/workshop.ts'

type MotionConstructor = typeof DeviceMotionEvent & { requestPermission?: () => Promise<'granted' | 'denied'> }
export const motionSupported = () => typeof window !== 'undefined' && 'DeviceMotionEvent' in window
export const motionNeedsPermission = () => motionSupported() && typeof (DeviceMotionEvent as MotionConstructor).requestPermission === 'function'
export const touchDevice = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

// Must be called from a tap. On iOS this shows the system permission prompt. Elsewhere it confirms that motion events actually arrive.
export async function enablePhoneShake() {
  const set = (motion: 'on' | 'denied' | 'unsupported') => useWorkshop.setState({ motion })
  if (!motionSupported()) { set('unsupported'); return }
  try {
    if (motionNeedsPermission() && await (DeviceMotionEvent as MotionConstructor).requestPermission!() !== 'granted') { set('denied'); return }
  } catch { set('denied'); return }
  const arrived = await new Promise<boolean>(resolve => {
    const done = (value: boolean) => { window.removeEventListener('devicemotion', probe); clearTimeout(timer); resolve(value) }
    const probe = (event: DeviceMotionEvent) => {
      const a = event.acceleration, g = event.accelerationIncludingGravity
      if ((a && a.x != null) || (g && g.x != null)) done(true)
    }
    const timer = setTimeout(() => done(false), 1600)
    window.addEventListener('devicemotion', probe)
  })
  set(arrived ? 'on' : 'unsupported')
}
export function disablePhoneShake() { useWorkshop.setState({ motion: 'off' }) }

// Subscribes to DeviceMotion while phone shake is enabled. The callback is the same intent path as drag and the Shake button.
export function usePhoneShake(onShake: (intensity: number) => void) {
  const motion = useWorkshop(s => s.motion)
  const callback = useRef(onShake)
  callback.current = onShake
  useEffect(() => {
    if (motion !== 'on') return
    const detector = new ShakeDetector()
    const handle = (event: DeviceMotionEvent) => {
      const intensity = detector.push(event.timeStamp, event.acceleration, event.accelerationIncludingGravity)
      if (intensity !== undefined) callback.current(intensity)
    }
    window.addEventListener('devicemotion', handle)
    return () => window.removeEventListener('devicemotion', handle)
  }, [motion])
}

export function vibrateForCue(cue: SoundCue) {
  const { haptics, reduced } = useWorkshop.getState().settings
  if (!haptics || reduced || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  const pattern = cue.acoustic ? hapticPattern(planRattle(cue.acoustic, cue.intensity ?? .5)) : []
  if (pattern.length) navigator.vibrate(pattern)
}
