import { create } from 'zustand'
import type { RoomView, SoundCue } from '../../shared/protocol.ts'

export type Graphics = 'Auto' | 'Low' | 'Medium' | 'High'
export type Preferences = { name: string; music: number; ambience: number; effects: number; muted: boolean; visual: boolean; reduced: boolean; graphics: Graphics; location: boolean }
const defaults: Preferences = {
  name: '', music: .26, ambience: .48, effects: .82, muted: false, visual: false,
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, graphics: 'Auto', location: false,
}
function preferences() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem('rattle-preferences') ?? '{}') } }
  catch { return defaults }
}
export type Session = { code: string; player: string; token: string; destination: string }
type Store = {
  status: 'idle' | 'dialing' | 'joining' | 'online' | 'retrying' | 'offline';
  room?: RoomView; session?: Session; error?: string; clue?: SoundCue; clueTick: number;
  latency?: number; settings: Preferences; setSettings: (changes: Partial<Preferences>) => void;
}
export const useWorkshop = create<Store>(set => ({
  status: 'idle', settings: preferences(), clueTick: 0,
  setSettings: changes => set(state => {
    const settings = { ...state.settings, ...changes }
    try { localStorage.setItem('rattle-preferences', JSON.stringify(settings)) } catch { /* private browsing */ }
    return { settings }
  }),
}))
