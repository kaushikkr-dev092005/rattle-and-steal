import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Environment, Lightformer, OrthographicCamera, RoundedBox } from '@react-three/drei'
import { ACESFilmicToneMapping, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Group, MathUtils, Mesh, Vector3, type CanvasTexture } from 'three'
import type { GiftView, RoomView } from '../../shared/protocol.ts'
import type { Graphics } from '../store/workshop.ts'
import { InstancedMesh, Object3D } from 'three'
import { crowdLive, live, serverNow } from '../network/connection.ts'
import { EMOTE_COLOR, type Emote } from '../../shared/crowd.ts'
import { motion } from '../game/interactions.ts'
import { boardShadow, paperMaps, runner, shippingTag, wood, wrappings } from './materials.ts'
import { TreasureModel } from './Treasures.tsx'

const positions = [[-1.66, -1.10], [0, -1.52], [1.66, -1.08], [-1.02, .61], [1.02, .61]]
const seats = [[0, 2.26], [-2.65, .49], [0, -2.63], [2.65, .49]]
const shade = new Color('#f5c586')
const gold = '#c49859'
const clamp = MathUtils.clamp
const smooth = MathUtils.damp
type Props = { room: RoomView; active: string; canAct: boolean; reduced: boolean; quality: Graphics; destination: string; onGrip: (gift: GiftView, e: PointerEvent) => void; onSelect: (gift: GiftView) => void }

function RibbonLoop({ side, angle, color }: { side: number; angle: number; color: string }) {
  const geometry = useMemo(() => {
    const curve = new CatmullRomCurve3([
      [0,0,0], [.18,.22,-.03], [.41,.25,0], [.41,.09,.035], [.21,.035,.065], [.01,.005,0],
    ].map(([x,y,z]) => new Vector3(x * side, y, z)))
    const p: number[] = []
    const indices: number[] = []
    for (let i = 0; i <= 20; i++) {
      const v = curve.getPoint(i / 20)
      const width = .033 + Math.sin(i / 20 * Math.PI) * .043
      p.push(v.x, v.y, v.z - width, v.x, v.y + .014 * side, v.z + width)
      if (i) { const n = i * 2; indices.push(n - 2, n - 1, n, n - 1, n + 1, n) }
    }
    const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(p, 3))
    g.setIndex(indices); g.computeVertexNormals()
    return g
  }, [side])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh rotation={[0, angle, 0]} geometry={geometry}><meshStandardMaterial side={DoubleSide} color={color} metalness={.45} roughness={.38}/></mesh>
}
function BoxArt({ style, lid, bow, wrap, tag }: { style: number; lid: React.RefObject<Group | null>; bow: React.RefObject<Group | null>; wrap: React.RefObject<Group | null>; tag: CanvasTexture }) {
  const item = wrappings[style]
  const { width: w, height: h, depth: d, ribbon } = item
  const ribbonMaterial = <meshStandardMaterial color={ribbon} metalness={.38} roughness={.4}/>
  return <group>
    <group ref={wrap}>
      <RoundedBox args={[w, h, d]} radius={.048} smoothness={2} position={[0, h / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial map={paperMaps[style]} bumpMap={paperMaps[style]} bumpScale={.018} roughness={.82} color="#fff6e6"/>
      </RoundedBox>
      <mesh position={[0,h * .47,d / 2 + .008]}><boxGeometry args={[.153,h * .94,.014]}/>{ribbonMaterial}</mesh>
      <mesh position={[0,h * .47,-d / 2 - .008]}><boxGeometry args={[.153,h * .94,.014]}/>{ribbonMaterial}</mesh>
      <mesh position={[w / 2 + .008,h * .47,0]}><boxGeometry args={[.014,h * .94,.153]}/>{ribbonMaterial}</mesh>
      <mesh position={[-w / 2 - .008,h * .47,0]}><boxGeometry args={[.014,h * .94,.153]}/>{ribbonMaterial}</mesh>
      <mesh position={[w * .26, h * .66,d / 2 + .019]} rotation={[0,0,-.24]}><planeGeometry args={[.25,.25]}/><meshStandardMaterial map={tag} roughness={.9}/></mesh>
      <mesh position={[w * .235,h * .79,d/2 + .027]} rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[.042,.046,.023,12]}/><meshStandardMaterial color="#8d192f" roughness={.54}/></mesh>
    </group>
    <group ref={lid} position={[0, h, 0]}>
      <RoundedBox args={[w * 1.044,.13,d * 1.046]} radius={.035} smoothness={2} castShadow><meshStandardMaterial map={paperMaps[style]} roughness={.72} color="#fff4d6"/></RoundedBox>
      <group ref={bow}>
        <mesh position={[0,.071,0]}><boxGeometry args={[.16,.016,d * 1.05]}/>{ribbonMaterial}</mesh>
        <mesh position={[0,.077,0]}><boxGeometry args={[w * 1.05,.018,.15]}/>{ribbonMaterial}</mesh>
        <group position={[0,.097,.005]}>
          <RibbonLoop side={-1} angle={-.21} color={ribbon}/><RibbonLoop side={1} angle={-.23} color={ribbon}/>
          <RibbonLoop side={-1} angle={.66} color={ribbon}/><RibbonLoop side={1} angle={.64} color={ribbon}/>
          <mesh scale={[.105,.069,.109]}><sphereGeometry args={[1,16,10]}/>{ribbonMaterial}</mesh>
        </group>
      </group>
    </group>
  </group>
}
function Parcel({ gift, room, selected, reduced, onGrip, onSelect, tag }: { gift: GiftView; room: RoomView; selected: boolean; reduced: boolean; onGrip: Props['onGrip']; onSelect: Props['onSelect']; tag: CanvasTexture }) {
  const [hover, setHover] = useState(false)
  const group = useRef<Group>(null)
  const lid = useRef<Group>(null), bow = useRef<Group>(null), wrap = useRef<Group>(null), object = useRef<Group>(null)
  const halo = useRef<Mesh>(null)
  const spark = useRef<Group>(null)
  const velocity = useRef(new Vector3())
  const { width, height } = wrappings[gift.style]
  const [baseX, baseZ] = positions[gift.slot]
  const seat = seats[room.players.find(p => p.id === gift.owner)?.seat ?? 0]
  const opening = room.reveal?.gift === gift.id ? room.reveal : undefined
  const fight = room.battle?.gift === gift.id
  useFrame((_, frameDelta) => {
    const g = group.current
    if (!g) return
    const dt = Math.min(frameDelta, .034)
    const now = serverNow()
    const cinematic = !!opening && !reduced
    const progress = opening ? clamp((now - opening.at) / 1100, 0, 1) : 1
    const open = !!gift.treasure && (reduced || !opening || progress > .22)
    const held = !gift.owner && motion.gift === gift.id
    const pulse = held && motion.pulse ? Math.max(0, 1 - (performance.now() - motion.pulse) / 480) : 0
    const grip = held && (motion.pulse === 0 || pulse > 0)
    const weight = live.inertia
    const tension = live.tension
    const ripple = reduced ? 0 : Math.sin(now * .027) * .025
    const x = fight ? -tension * 2.3 : cinematic ? 0 : gift.owner ? seat[0] : baseX
    const z = fight ? -.2 : cinematic ? .01 : gift.owner ? seat[1] : baseZ
    const dx = x + (grip && !reduced ? motion.x * (1 - weight * .32) + Math.sin(pulse * 35) * pulse * .18 : 0)
    const dy = fight ? .16 + ripple * 1.4 : grip && !reduced ? .72 + motion.y + Math.abs(ripple) + pulse * .15 + motion.oomph * .045 : hover && !gift.owner && !reduced ? .095 : 0
    const dz = z + (grip && !reduced ? .15 - motion.y * .33 : 0)
    const k = 92 - weight * 25
    const damping = 2 * Math.sqrt(k) * .79
    const v = velocity.current
    v.x += ((dx - g.position.x) * k - v.x * damping) * dt
    v.y += ((dy - g.position.y) * k - v.y * damping) * dt
    v.z += ((dz - g.position.z) * k - v.z * damping) * dt
    g.position.addScaledVector(v, dt)
    g.rotation.y = smooth(g.rotation.y, fight ? tension * .51 + ripple * 4 : cinematic ? Math.sin(now * .0016) * .26 : (gift.slot - 2) * .111 + (grip && !reduced ? motion.ry + pulse * .22 : 0), 11, dt)
    g.rotation.z = smooth(g.rotation.z, grip && !reduced ? -motion.ry * .6 + pulse * .18 : fight ? ripple * 2.9 : 0, 12, dt)
    g.rotation.x = smooth(g.rotation.x, grip && !reduced ? motion.rx : 0, 11, dt)
    if (halo.current) { halo.current.visible = !gift.owner && (hover || selected); halo.current.scale.setScalar(selected ? 1.12 : 1) }
    if (wrap.current && lid.current && bow.current) {
      const peel = gift.owner ? clamp((progress - .13) * 1.45, 0, 1) : 0
      wrap.current.visible = !gift.owner || (cinematic && peel < 1)
      wrap.current.scale.set(1 + peel * .29, Math.max(.02, 1 - peel), 1 + peel * .29)
      lid.current.visible = wrap.current.visible
      lid.current.position.set(peel * (1.18 + width * .2), height + Math.sin(peel * Math.PI) * .92 - height * peel, peel * .25)
      lid.current.rotation.set(peel * .85, peel * .95, -peel * .7)
      lid.current.scale.setScalar(Math.max(.01, 1 - peel * .88))
      bow.current.rotation.y = peel * 2.3
      bow.current.scale.setScalar(1 - peel * .58)
    }
    if (object.current) {
      object.current.visible = open
      const size = cinematic ? clamp((progress - .2) * 2.35, .01, 1.35) : .85
      object.current.scale.setScalar(size)
      object.current.position.y = cinematic ? Math.sin(progress * Math.PI * .66) * .44 : fight ? .20 : 0
      object.current.rotation.y = cinematic ? progress * 4.3 : 0
    }
    if (spark.current) {
      spark.current.visible = cinematic && progress > .25 && now < opening!.until - 200
      spark.current.rotation.y = progress * 4
      spark.current.scale.setScalar(.35 + progress * 1.0)
    }
  })
  function pointer(e: ThreeEvent<PointerEvent>) { e.stopPropagation(); onGrip(gift, e.nativeEvent) }
  return <group ref={group} position={[baseX,0,baseZ]} onPointerDown={pointer} onPointerOver={e => { e.stopPropagation(); setHover(true) }} onPointerOut={() => setHover(false)} onClick={e => { e.stopPropagation(); onSelect(gift) }}>
    <mesh ref={halo} rotation={[-Math.PI/2,0,0]} position={[0,.013,0]} visible={false}><ringGeometry args={[.69,.715,48]}/><meshBasicMaterial color={shade} transparent opacity={.82}/></mesh>
    <BoxArt style={gift.style} lid={lid} bow={bow} wrap={wrap} tag={tag}/>
    {gift.treasure && <group ref={object} visible={!opening}><TreasureModel model={gift.treasure.model}/></group>}
    {gift.treasure && <group ref={spark} visible={false}>{Array.from({ length: gift.treasure.rarity === 'Heirloom' ? 16 : 8 }, (_, i) => <mesh key={i} position={[Math.sin(i * 7) * (.7 + (i % 3) * .1), .20 + (i % 5) * .26, Math.cos(i * 7) * .74]} rotation={[0,i,.54]}><octahedronGeometry args={[.019 + (i % 3) * .008]}/><meshBasicMaterial color={i % 3 ? '#f5c962' : '#fff1a8'}/></mesh>)}</group>}
  </group>
}
function Board({ reduced, quality }: { reduced: boolean; quality: Graphics }) {
  const flame = useRef<Mesh>(null)
  useFrame(({ clock }) => {
    if (!flame.current || reduced) return
    const t = clock.elapsedTime
    flame.current.scale.set(.043 + Math.sin(t * 16) * .006, .13 + Math.sin(t * 7.8) * .022, .045)
    flame.current.rotation.z = Math.sin(t * 8) * .16
  })
  return <group>
    <mesh position={[0,-1.86,.27]} rotation={[-Math.PI/2,0,0]} scale={[1,.73,1]}>
      <planeGeometry args={[9.2,8.3]}/><meshBasicMaterial map={boardShadow} transparent depthWrite={false} opacity={.71}/>
    </mesh>
    {([-1, 1] as const).map(side => <group key={side} position={[side * 1.73,-.23,1.25]} rotation={[0,0,side * .26]}>
      <mesh position={[0,-.77,0]} castShadow><cylinderGeometry args={[.23,.132,1.63,18]}/><meshStandardMaterial map={wood} color="#70492f" roughness={.71}/></mesh>
      <mesh position={[0,-.15,0]}><cylinderGeometry args={[.258,.214,.21,18]}/><meshStandardMaterial color="#6a3e28" roughness={.52}/></mesh>
      <mesh position={[0,-1.57,0]}><cylinderGeometry args={[.137,.16,.15,18]}/><meshStandardMaterial color="#472d21" roughness={.64}/></mesh>
    </group>)}
    <mesh position={[0,-.21,0]} scale={[1,1,.84]} receiveShadow><cylinderGeometry args={[3.59,3.52,.39,72]}/><meshStandardMaterial map={wood} color="#b9835b" roughness={.64}/></mesh>
    <mesh position={[0,.003,0]} rotation={[-Math.PI/2,0,0]} scale={[1,.84,1]} receiveShadow><circleGeometry args={[3.54,72]}/><meshStandardMaterial map={wood} bumpMap={wood} bumpScale={.036} color="#c19372" roughness={.67}/></mesh>
    <mesh position={[0,.011,0]} rotation={[-Math.PI/2,0,0]} scale={[1,.84,1]}><torusGeometry args={[3.36,.018,6,72]}/><meshStandardMaterial color={gold} metalness={.47} roughness={.43}/></mesh>
    <mesh position={[0,-.25,0]} rotation={[-Math.PI/2,0,0]} scale={[1,.84,1]}><torusGeometry args={[3.56,.037,6,72]}/><meshStandardMaterial color="#442115" roughness={.56}/></mesh>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,.018,0]} receiveShadow><planeGeometry args={[2.5,5.42]}/><meshStandardMaterial map={runner} roughness={.97} color="#d7a492"/></mesh>
    {seats.map(([x,z], i) => <group key={i} position={[x,.021,z]}><mesh rotation={[-Math.PI/2,0,0]}><ringGeometry args={[.46,.473,32]}/><meshStandardMaterial color={gold} metalness={.32} opacity={.64} transparent/></mesh><mesh rotation={[-Math.PI/2,0,0]}><circleGeometry args={[.46,32]}/><meshStandardMaterial color={i % 2 ? '#321b16' : '#401921'} opacity={.48} transparent/></mesh></group>)}
    <group position={[-2.42,.045,-1.32]}>
      <mesh position={[0,.07,0]}><cylinderGeometry args={[.22,.25,.13,28]}/><meshStandardMaterial color={gold} metalness={.65} roughness={.37}/></mesh>
      <mesh position={[0,.34,0]}><cylinderGeometry args={[.115,.127,.46,24]}/><meshStandardMaterial color="#f0c78e" roughness={.58}/></mesh>
      <mesh ref={flame} position={[0,.65,0]} scale={[.042,.13,.045]}><sphereGeometry args={[1,12,10]}/><meshBasicMaterial color="#fff0a4" toneMapped={false}/></mesh>
      {quality !== 'Low' && <pointLight color="#ff9a41" intensity={9.6} distance={4} position={[0,.67,0]}/>}
    </group>
    <group position={[2.43,.04,-1.3]} rotation={[0,.43,0]}>
      <mesh rotation={[Math.PI/2,0,0]}><torusGeometry args={[.23,.038,8,28]}/><meshStandardMaterial color="#9c6b35" metalness={.5} roughness={.45}/></mesh>
      {[-1,1].map(side => <mesh key={side} position={[side*.14,.045,0]} rotation={[0,side*.56,side*.34]}><capsuleGeometry args={[.042,.44,5,8]}/><meshStandardMaterial color={side === 1 ? '#183d32' : '#375443'} roughness={.9}/></mesh>)}
    </group>
  </group>
}
// Emote particles from the crowd float up over the table. Capped by graphics quality and absent with reduced motion.
function CrowdBurst({ quality, reduced }: { quality: Graphics; reduced: boolean }) {
  const cap = reduced ? 0 : quality === 'Low' ? 24 : quality === 'High' ? 120 : 60
  const mesh = useRef<InstancedMesh>(null)
  const pool = useMemo(() => Array.from({ length: cap }, () => ({ born: -1, x: 0, z: 0, rise: 1, sway: 0, size: 1 })), [cap])
  const dummy = useMemo(() => new Object3D(), [])
  const color = useMemo(() => new Color(), [])
  const next = useRef(0)
  useFrame(() => {
    const target = mesh.current
    if (!target || !cap) return
    const now = performance.now()
    for (const burst of crowdLive.bursts.splice(0)) {
      for (const [kind, count] of Object.entries(burst.counts) as Array<[Emote, number]>) {
        for (let i = 0; i < Math.min(count, 6); i++) {
          const slot = pool[next.current++ % cap]
          Object.assign(slot, { born: now, x: (Math.random() - .5) * 6, z: -1.8 + Math.random() * 3.6, rise: 1.6 + Math.random() * .9, sway: Math.random() * 6.3, size: .7 + Math.random() * .7 })
          target.setColorAt(pool.indexOf(slot), color.set(EMOTE_COLOR[kind] ?? '#ffffff'))
        }
      }
      if (target.instanceColor) target.instanceColor.needsUpdate = true
    }
    pool.forEach((p, i) => {
      const age = (now - p.born) / 2300
      if (p.born < 0 || age >= 1) { dummy.scale.setScalar(0); dummy.position.set(0, -9, 0) }
      else {
        dummy.position.set(p.x + Math.sin(p.sway + age * 5) * .18, .35 + age * p.rise, p.z)
        dummy.scale.setScalar(p.size * Math.sin(Math.min(1, age * 4)) * (1 - age * .55))
      }
      dummy.updateMatrix()
      target.setMatrixAt(i, dummy.matrix)
    })
    target.instanceMatrix.needsUpdate = true
  })
  return cap ? <instancedMesh ref={mesh} args={[undefined, undefined, cap]} frustumCulled={false}><sphereGeometry args={[.06, 8, 8]}/><meshBasicMaterial toneMapped={false}/></instancedMesh> : null
}
function TensionRibbon() {
  const rope = useRef<Mesh>(null)
  useFrame(() => { if (rope.current) { rope.current.position.x = -live.tension * .43; rope.current.rotation.z = Math.PI / 2 + live.tension * .08 } })
  return <mesh ref={rope} position={[0,.13,-.2]} rotation={[0,0,Math.PI/2]}><cylinderGeometry args={[.024,.031,5.46,9]}/><meshStandardMaterial color="#e6ab66" roughness={.76}/></mesh>
}
function Camera() {
  const size = useThree(s => s.size)
  return <OrthographicCamera makeDefault position={[0,6.7,8.7]} zoom={Math.max(34, Math.min(size.width / 8.0, size.height / 5.7))} onUpdate={c => c.lookAt(0,.24,0)} near={.1} far={50}/>
}
function Adaptive({ base, change }: { base: number; change: (value: number) => void }) {
  const samples = useRef({ time: 0, frames: 0, done: false })
  useFrame((_, dt) => {
    const s = samples.current
    if (s.done || document.hidden) return
    s.time += dt; s.frames++
    if (s.time >= 3 && s.frames > 5) { s.done = true; if (s.frames / s.time < 34) change(Math.max(.75, base * .68)) }
  })
  return null
}
class RenderingBoundary extends Component<{ children: ReactNode; alternative: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.alternative : this.props.children }
}
let supportsWebGL: boolean | undefined
function checkWebGL() {
  if (supportsWebGL !== undefined) return supportsWebGL
  try {
    const context = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' })
    supportsWebGL = !!context
    context?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch { supportsWebGL = false }
  return supportsWebGL
}
export default function Stage(props: Props) {
  const { room, quality, reduced, active, onSelect, destination } = props
  const tag = useMemo(() => shippingTag(destination), [destination])
  useEffect(() => () => tag.dispose(), [tag])
  const dpr = quality === 'Low' ? 1 : quality === 'High' ? 1.65 : 1.25
  const [adaptive, setAdaptive] = useState(dpr)
  const [supported, setSupported] = useState(checkWebGL)
  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => { setAdaptive(dpr) }, [dpr])
  useEffect(() => {
    const host = stage.current
    const lost = () => setSupported(false)
    host?.addEventListener('webglcontextlost', lost, true)
    return () => host?.removeEventListener('webglcontextlost', lost, true)
  }, [])
  const fallback = <div className="scene-fallback" aria-label="Simplified tabletop">{room.gifts.map(g => <button key={g.id} onClick={() => onSelect(g)} className={g.id === active ? 'selected' : ''} style={{ backgroundColor: wrappings[g.style].paper }}><span>{g.treasure?.name ?? wrappings[g.style].name}</span></button>)}</div>
  if (!supported) return fallback
  return <div className="stage-renderer" ref={stage}><RenderingBoundary alternative={fallback}><Canvas className={'workshop-canvas ' + (props.canAct ? 'can-act' : '')} shadows={quality !== 'Low'} dpr={Math.min(window.devicePixelRatio || 1, adaptive)} gl={{ alpha: true, antialias: quality !== 'Low', powerPreference: 'high-performance', toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.23 }}>
    <Camera/>
    {quality === 'Auto' && <Adaptive key={dpr} base={dpr} change={setAdaptive}/>}
    <ambientLight color="#ffe0c0" intensity={.68}/>
    <hemisphereLight args={['#bfd5fd','#4f2115',1.2]}/>
    <directionalLight position={[-3.7,6,3.5]} intensity={2.55} color="#ffd0a0" castShadow={quality !== 'Low'} shadow-mapSize={[quality === 'High' ? 1536 : 1024, quality === 'High' ? 1536 : 1024]} shadow-camera-left={-4} shadow-camera-right={4} shadow-camera-top={4} shadow-camera-bottom={-4} shadow-normalBias={.033}/>
    <directionalLight position={[3,4,-4]} intensity={1.05} color="#88a4d5"/>
    {quality === 'High' && <Environment resolution={64}><Lightformer intensity={1.8} scale={[8,3,1]} position={[0,5,0]} rotation={[Math.PI/2,0,0]} color="#ffe2b2"/><Lightformer intensity={.6} position={[2,2,3]} scale={3}/></Environment>}
    <Board quality={quality} reduced={reduced}/>
<CrowdBurst quality={quality} reduced={reduced}/>
    {room.battle && <TensionRibbon/>}
    {room.gifts.map(gift => <Parcel key={gift.id} {...props} gift={gift} selected={gift.id === active} tag={tag}/>)}
  </Canvas></RenderingBoundary></div>
}
