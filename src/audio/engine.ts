import type { SoundCue } from '../../shared/protocol.ts'
import { useWorkshop } from '../store/workshop.ts'
import { planRattle, type RattlePlan } from './rattle.ts'

class WorkshopAudio {
  private audio?: AudioContext
  private sfx?: GainNode
  private ambience?: GainNode
  private score?: GainNode
  private master?: GainNode
  private noise?: AudioBuffer
  private voices = new Set<AudioScheduledSourceNode>()
  private musicTimer?: number
  private phrase = 0
  unlock() {
    if (this.audio?.state === 'closed') return
    if (this.audio) { void this.audio.resume().catch(() => {}); return }
    try {
      const a = this.audio = new AudioContext()
      this.master = a.createGain()
      const compressor = a.createDynamicsCompressor()
      this.master.connect(compressor).connect(a.destination)
      this.sfx = a.createGain()
      this.score = a.createGain()
      this.ambience = a.createGain()
      for (const bus of [this.sfx, this.score, this.ambience]) bus.connect(this.master)
      this.noise = a.createBuffer(1, a.sampleRate * 3, a.sampleRate)
      const data = this.noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      const wind = a.createBufferSource()
      const warmth = a.createBiquadFilter()
      warmth.type = 'lowpass'
      warmth.frequency.value = 190
      wind.buffer = this.noise
      wind.loop = true
      wind.connect(warmth).connect(this.ambience)
      wind.start()
      this.sync()
      void a.resume().catch(() => {})
      this.musicTimer = window.setInterval(() => this.chime(), 3800)
    } catch { /* audio is optional */ }
  }
  sync() {
    const a = this.audio
    if (!a || !this.master) return
    const state = useWorkshop.getState().settings
    this.master.gain.setTargetAtTime(state.muted ? 0 : .8, a.currentTime, .03)
    this.ambience?.gain.setTargetAtTime(state.ambience * .14, a.currentTime, .05)
    this.score?.gain.setTargetAtTime(state.music * .21, a.currentTime, .05)
    this.sfx?.gain.setTargetAtTime(state.effects * .8, a.currentTime, .03)
  }
  private keep(source: AudioScheduledSourceNode) {
    this.voices.add(source)
    if (this.voices.size > 64) {
      const oldest = this.voices.values().next().value
      try { oldest?.stop() } catch { /* already released */ }
      if (oldest) this.voices.delete(oldest)
    }
    source.addEventListener('ended', () => { source.disconnect(); this.voices.delete(source) }, { once: true })
  }
  private note(hz: number, start: number, duration: number, level: number, target: AudioNode, type: OscillatorType = 'sine', sweep = 0) {
    const a = this.audio!
    const source = a.createOscillator()
    const envelope = a.createGain()
    source.type = type
    source.frequency.setValueAtTime(hz, start)
    source.frequency.exponentialRampToValueAtTime(Math.max(25, hz * (1 + sweep)), start + duration * .85)
    envelope.gain.setValueAtTime(.001, start)
    envelope.gain.linearRampToValueAtTime(Math.max(.001, level), start + .008)
    envelope.gain.exponentialRampToValueAtTime(.001, start + duration)
    source.connect(envelope).connect(target)
    this.keep(source)
    source.addEventListener('ended', () => envelope.disconnect(), { once: true })
    source.start(start)
    source.stop(start + duration + .015)
  }
  private burst(start: number, duration: number, cutoff: number, level: number, target: AudioNode, sweep = 0) {
    const a = this.audio!
    const source = a.createBufferSource()
    const filter = a.createBiquadFilter()
    const envelope = a.createGain()
    source.buffer = this.noise!
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(cutoff, start)
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff * (.62 + sweep)), start + duration)
    envelope.gain.setValueAtTime(Math.max(.001, level), start)
    envelope.gain.exponentialRampToValueAtTime(.001, start + duration)
    source.connect(filter).connect(envelope).connect(target)
    this.keep(source)
    source.addEventListener('ended', () => { filter.disconnect(); envelope.disconnect() }, { once: true })
    source.start(start, Math.random() * 2, duration + .015)
  }
  // Plays a planned modal-synthesis rattle: every impact is a sum of damped sinusoids plus a short filtered noise burst.
  private rattle(plan: RattlePlan, target: AudioNode) {
    const start = this.audio!.currentTime + .012
    for (const impact of plan.impacts) {
      for (const mode of impact.modes) this.note(mode.hz, start + impact.at, Math.max(.04, mode.decay), mode.gain, target)
      if (impact.noise) this.burst(start + impact.at, Math.max(.03, impact.noise.decay), impact.noise.hz, impact.noise.gain, target)
    }
  }
  cue(cue: SoundCue) {
    const a = this.audio
    if (!a || a.state !== 'running' || !this.sfx) return
    const stereo = a.createStereoPanner()
    stereo.pan.value = Math.max(-.8, Math.min(.8, cue.pan))
    stereo.connect(this.sfx)
    if (cue.acoustic && useWorkshop.getState().features.acoustics) {
      this.rattle(planRattle(cue.acoustic, cue.intensity ?? .6), stereo)
      window.setTimeout(() => stereo.disconnect(), 2600)
      return
    }
    for (const hit of cue.hits) {
      const start = a.currentTime + .012 + hit.delay
      this.burst(start, hit.tail * .78, hit.lowpass, hit.gain * .43 * (1 - hit.tone * .58), stereo, hit.sweep)
      this.note(hit.hz, start, hit.tail, hit.gain * hit.tone * .38, stereo, 'sine', hit.sweep)
      this.note(hit.hz * 2.43, start + .003, hit.tail * .62, hit.gain * hit.tone * .105, stereo)
      this.note(107, start, .07, hit.gain * .08, stereo, 'triangle', -.3)
    }
    window.setTimeout(() => stereo.disconnect(), 1100)
  }
  play(kind: 'tap' | 'down' | 'up' | 'reveal' | 'rare' | 'dud' | 'pull' | 'tension' | 'win') {
    if (!this.audio || !this.sfx || this.audio.state !== 'running') return
    const now = this.audio.currentTime + .01
    if (kind === 'tap' || kind === 'down' || kind === 'up') {
      this.burst(now, .09, kind === 'tap' ? 1600 : 730, .21, this.sfx)
      this.note(kind === 'up' ? 113 : 185, now, .085, .11, this.sfx, 'triangle', -.35)
      return
    }
    if (kind === 'pull' || kind === 'tension') {
      this.note(kind === 'pull' ? 139 : 92, now, kind === 'pull' ? .27 : .95, kind === 'pull' ? .18 : .08, this.sfx, 'triangle', .32)
      if (kind === 'pull') this.burst(now, .13, 2100, .22, this.sfx)
      return
    }
    if (kind !== 'win') for (let i = 0; i < 4; i++) this.burst(now + i * .08, .14, 2200 + i * 500, .18, this.sfx)
    const melody = kind === 'dud' ? [240, 177, 108] : kind === 'rare' || kind === 'win' ? [329.6, 415.3, 493.9, 659.3, 830.6] : [329.6, 493.9, 587.3]
    melody.forEach((note, i) => this.note(note, now + .19 + i * .1, .58, .12 / (1 + i * .1), this.sfx!, 'triangle'))
  }
  private chime() {
    if (!this.audio || !this.score || !this.musicTimer || this.audio.state !== 'running' || document.hidden) return
    const chord = [[130.81, 196, 261.63], [110, 164.81, 261.63], [87.31, 174.61, 220], [98, 146.83, 246.94]][this.phrase++ % 4]
    const now = this.audio.currentTime + .025
    chord.forEach((note, i) => {
      this.note(note, now + i * .46, 2.4, .21, this.score!)
      this.note(note * 3.01, now + .28 + i * .46, 1.22, .077, this.score!)
    })
    if (this.ambience) this.burst(now + 1.1, .14, 1100, .28, this.ambience)
  }
}
export const audio = new WorkshopAudio()
useWorkshop.subscribe((state, previous) => { if (state.settings !== previous.settings) audio.sync() })
