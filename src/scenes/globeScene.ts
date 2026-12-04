import * as THREE from 'three'
import { FICTIONAL_CITIES, type Place } from '../../shared/globe.ts'

// A stylized globe: ocean sphere, graticule, glowing arcs. Plain three.js, loaded only by the /globe route.
export type Quality = { pixelRatio: number; segments: number; maxArcs: number }
export function qualityFor(setting: string): Quality {
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
  if (setting === 'Low') return { pixelRatio: 1, segments: 24, maxArcs: 12 }
  if (setting === 'High') return { pixelRatio: Math.min(2, dpr), segments: 64, maxArcs: 60 }
  if (setting === 'Medium') return { pixelRatio: Math.min(1.5, dpr), segments: 48, maxArcs: 32 }
  const weak = (navigator.hardwareConcurrency ?? 4) <= 4
  return { pixelRatio: Math.min(weak ? 1.25 : 1.75, dpr), segments: weak ? 32 : 48, maxArcs: weak ? 18 : 36 }
}
export function toVector(lat: number, lon: number, radius = 1) {
  const phi = (90 - lat) * Math.PI / 180
  const theta = (lon + 180) * Math.PI / 180
  return new THREE.Vector3(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta))
}
const DRAW = 1.4, HOLD = 2.6, FADE = 2.2
type Arc = { line: THREE.Mesh; points: THREE.Vector3[]; indices: number; age: number; bright: number; ends: THREE.Mesh[]; head: THREE.Mesh }
const TUBULAR = 56

export function createGlobe(host: HTMLElement, options: { reduced: boolean; quality: Quality }) {
  const { reduced, quality } = options
  const renderer = new THREE.WebGLRenderer({ antialias: quality.pixelRatio > 1, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(quality.pixelRatio)
  host.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(38, 1, .1, 20)
  camera.position.set(0, .35, 3.7)
  camera.lookAt(0, 0, 0)
  const globe = new THREE.Group()
  scene.add(globe)
  const ocean = new THREE.Mesh(new THREE.SphereGeometry(1, quality.segments, quality.segments), new THREE.MeshBasicMaterial({ color: 0x0b1c2c }))
  globe.add(ocean)
  const glow = new THREE.Mesh(new THREE.SphereGeometry(1.045, 32, 32), new THREE.MeshBasicMaterial({ color: 0x4f9bff, transparent: true, opacity: .07, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false }))
  scene.add(glow)
  // A dotted skin gives the sphere texture and shows rotation. There is no land map, so this is deliberately abstract.
  const skin: number[] = []
  const count = quality.segments > 40 ? 1800 : 700
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2, ring = Math.sqrt(1 - y * y), turn = i * Math.PI * (3 - Math.sqrt(5))
    skin.push(Math.cos(turn) * ring * 1.001, y * 1.001, Math.sin(turn) * ring * 1.001)
  }
  const dots = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(skin, 3)), new THREE.PointsMaterial({ color: 0x3f7ca8, size: .009, transparent: true, opacity: .75, depthWrite: false }))
  globe.add(dots)
  const lines: number[] = []
  for (let lat = -60; lat <= 60; lat += 30) for (let lon = -180; lon < 180; lon += 6) lines.push(...toVector(lat, lon, 1.002).toArray(), ...toVector(lat, lon + 6, 1.002).toArray())
  for (let lon = -180; lon < 180; lon += 30) for (let lat = -90; lat < 90; lat += 6) lines.push(...toVector(lat, lon, 1.002).toArray(), ...toVector(lat + 6, lon, 1.002).toArray())
  const graticule = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)), new THREE.LineBasicMaterial({ color: 0x2b6a94, transparent: true, opacity: .5 }))
  globe.add(graticule)
  const towns = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(FICTIONAL_CITIES.flatMap(city => toVector(city.lat, city.lon, 1.006).toArray()), 3)),
    new THREE.PointsMaterial({ color: 0xffe2a8, size: .026, transparent: true, opacity: .9, depthWrite: false }),
  )
  globe.add(towns)
  const arcs: Arc[] = []
  const dotGeometry = new THREE.SphereGeometry(.016, 8, 8)

  // Great-circle interpolation that lifts the middle of the arc. Near-opposite points have no unique great circle, so one end is nudged north.
  function curve(a: THREE.Vector3, from: THREE.Vector3) {
    let b = from
    if (a.clone().add(b).length() < .25) b = b.clone().add(new THREE.Vector3(0, .35, 0)).normalize()
    const angle = Math.min(a.angleTo(b), 3.0)
    const sin = Math.sin(angle) || 1
    const points: THREE.Vector3[] = []
    for (let i = 0; i <= 56; i++) {
      const t = i / 56
      const spot = a.clone().multiplyScalar(Math.sin((1 - t) * angle) / sin).add(b.clone().multiplyScalar(Math.sin(t * angle) / sin))
      points.push(spot.normalize().multiplyScalar(1.004 + Math.sin(Math.PI * t) * (.05 + .26 * angle / Math.PI)))
    }
    return points
  }  function addArc(from: Place, to: Place, live: boolean) {
    const a = toVector(from.lat, from.lon), b = toVector(to.lat, to.lon)
    const points = curve(a, b)
    const radial = quality.segments > 40 ? 5 : 3
    const geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), TUBULAR, live ? .0065 : .0045, radial, false)
    const material = new THREE.MeshBasicMaterial({ color: live ? 0xffc65a : 0x6fd6c4, transparent: true, opacity: live ? 1 : .6, blending: THREE.AdditiveBlending, depthWrite: false })
    const line = new THREE.Mesh(geometry, material)
    const ends = [a, b].map((spot, i) => {
      const dot = new THREE.Mesh(dotGeometry, new THREE.MeshBasicMaterial({ color: i ? (live ? 0xff6b5a : 0x6fd6c4) : 0xffffff, transparent: true, opacity: 0 }))
      dot.position.copy(spot.clone().multiplyScalar(1.01))
      dot.scale.setScalar(live ? 1.5 : 1)
      globe.add(dot)
      return dot
    })
    const head = new THREE.Mesh(dotGeometry, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }))
    head.scale.setScalar(live ? 1.8 : 1.2)
    globe.add(head)
    globe.add(line)
    const indices = geometry.index!.count
    const arc: Arc = { line, points, indices, age: reduced ? DRAW : 0, bright: live ? 1 : .6, ends, head }
    geometry.setDrawRange(0, reduced ? indices : 0)
    arcs.push(arc)
    while (arcs.length > quality.maxArcs) retire(arcs.shift()!)
  }
  function retire(arc: Arc) {
    globe.remove(arc.line, arc.head)
    arc.line.geometry.dispose();(arc.line.material as THREE.Material).dispose();(arc.head.material as THREE.Material).dispose()
    for (const dot of arc.ends) { globe.remove(dot);(dot.material as THREE.Material).dispose() }
  }
  let width = 1, height = 1
  function resize() {
    width = Math.max(200, host.clientWidth); height = Math.max(200, host.clientHeight)
    renderer.setSize(width, height, false)
    renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%'
    camera.aspect = width / height
    camera.position.z = width / height < 1 ? 4.9 : 3.7
    camera.updateProjectionMatrix()
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  let spin = .4, drag: { x: number; y: number } | undefined, tilt = .22
  globe.rotation.x = tilt
  const down = (event: PointerEvent) => { drag = { x: event.clientX, y: event.clientY }; renderer.domElement.setPointerCapture(event.pointerId) }
  const move = (event: PointerEvent) => {
    if (!drag) return
    globe.rotation.y += (event.clientX - drag.x) * .006
    tilt = Math.max(-.7, Math.min(.7, tilt + (event.clientY - drag.y) * .004)); globe.rotation.x = tilt
    drag = { x: event.clientX, y: event.clientY }
  }
  const up = () => { drag = undefined }
  renderer.domElement.addEventListener('pointerdown', down); renderer.domElement.addEventListener('pointermove', move)
  renderer.domElement.addEventListener('pointerup', up); renderer.domElement.addEventListener('pointercancel', up)
  let frame = 0, last = performance.now(), stopped = false
  function tick(now: number) {
    if (stopped) return
    frame = requestAnimationFrame(tick)
    if (document.hidden) { last = now; return }
    const dt = Math.min(.1, (now - last) / 1000)
    last = now
    if (!reduced && !drag) globe.rotation.y += dt * .1 * spin
    for (let i = arcs.length - 1; i >= 0; i--) {
      const arc = arcs[i]
      arc.age += dt
      const material = arc.line.material as THREE.MeshBasicMaterial
      const drawn = Math.min(1, arc.age / DRAW)
      const rows = Math.max(1, Math.floor(TUBULAR * (reduced ? 1 : drawn)))
      arc.line.geometry.setDrawRange(0, Math.floor(arc.indices * rows / TUBULAR))
      const fade = arc.age < DRAW + HOLD ? 1 : Math.max(0, 1 - (arc.age - DRAW - HOLD) / FADE)
      material.opacity = arc.bright * fade
      const spot = arc.points[Math.min(arc.points.length - 1, Math.floor(drawn * (arc.points.length - 1)))]
      arc.head.position.copy(spot)
      ;(arc.head.material as THREE.MeshBasicMaterial).opacity = drawn >= 1 ? 0 : 1
      arc.ends.forEach((dot, k) => { (dot.material as THREE.MeshBasicMaterial).opacity = fade * (k === 0 ? Math.min(1, arc.age * 3) : drawn >= 1 ? 1 : 0) * (arc.bright > .7 ? 1 : .6) })
      if (arc.age > DRAW + HOLD + FADE) { retire(arc); arcs.splice(i, 1) }
    }
    renderer.render(scene, camera)
  }
  frame = requestAnimationFrame(tick)
  return {
    addArc, get arcs() { return arcs.length },
    dispose() {
      stopped = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      for (const arc of arcs) retire(arc)
      renderer.domElement.removeEventListener('pointerdown', down); renderer.domElement.removeEventListener('pointermove', move)
      renderer.domElement.removeEventListener('pointerup', up); renderer.domElement.removeEventListener('pointercancel', up)
      renderer.dispose(); renderer.domElement.remove()
      for (const object of [ocean, glow, graticule, towns, dots]) { object.geometry.dispose();(object.material as THREE.Material).dispose() }
    },
  }
}
