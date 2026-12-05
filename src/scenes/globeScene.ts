import * as THREE from 'three'
import type { Place } from '../../shared/globe.ts'
import { isLand } from './landMask.ts'

// A halftone globe: a white, softly shaded sphere with evenly spaced black dots wherever there is land, and glowing arcs for steals.
// Plain three.js, loaded only by the /globe route. The land comes from a half-degree Natural Earth mask (see landMask.ts).
export type Quality = { pixelRatio: number; spacing: number; maxArcs: number }
export function qualityFor(setting: string): Quality {
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
  if (setting === 'Low') return { pixelRatio: 1, spacing: 4, maxArcs: 12 }
  if (setting === 'High') return { pixelRatio: Math.min(2, dpr), spacing: 2.2, maxArcs: 60 }
  if (setting === 'Medium') return { pixelRatio: Math.min(1.5, dpr), spacing: 3, maxArcs: 32 }
  const weak = (navigator.hardwareConcurrency ?? 4) <= 4
  return { pixelRatio: Math.min(weak ? 1.25 : 1.75, dpr), spacing: weak ? 3.4 : 2.6, maxArcs: weak ? 18 : 36 }
}
export function toVector(lat: number, lon: number, radius = 1) {
  const phi = (90 - lat) * Math.PI / 180
  const theta = (lon + 180) * Math.PI / 180
  return new THREE.Vector3(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta))
}
// Land dots on a grid whose columns thin out towards the poles, so neighbours stay about one spacing apart everywhere.
export function landDots(spacing: number) {
  const dots: Array<{ lat: number; lon: number }> = []
  for (let lat = -58 + spacing / 2; lat < 90; lat += spacing) {
    const columns = Math.max(1, Math.round(360 * Math.cos(lat * Math.PI / 180) / spacing))
    for (let i = 0; i < columns; i++) {
      const lon = -180 + (i + (Math.round((lat + 90) / spacing) % 2 ? .5 : 0)) * 360 / columns
      if (isLand(lat, lon)) dots.push({ lat, lon })
    }
  }
  return dots
}
const DRAW = 1.5, HOLD = 3, FADE = 2.2
const LIVE = 0xff3b1f, SAMPLE = 0x2f6fe4
type Arc = { line: THREE.Mesh; points: THREE.Vector3[]; indices: number; age: number; bright: number; ends: THREE.Mesh[]; head: THREE.Mesh }
const TUBULAR = 56

const sphereShader = {
  vertexShader: 'varying vec3 vN; void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  // White in the middle, easing to cool grey at the rim, a little darker towards the lower right, as in the reference pictures.
  fragmentShader: `varying vec3 vN; void main() {
    float facing = clamp(vN.z, 0.0, 1.0);
    float rim = pow(1.0 - facing, 2.1);
    vec3 grey = vec3(0.78, 0.80, 0.84);
    float side = clamp(dot(normalize(vN.xy + 1e-4), normalize(vec2(0.65, -0.75))), 0.0, 1.0) * rim;
    vec3 color = mix(vec3(1.0), grey, clamp(rim * 0.95 + side * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(color, 1.0);
  }`,
}
const haloShader = {
  vertexShader: sphereShader.vertexShader,
  // A soft grey glow just outside the silhouette, so the white sphere separates from a white page.
  fragmentShader: `varying vec3 vN; void main() {
    float edge = pow(clamp(1.0 - abs(vN.z), 0.0, 1.0), 4.0);
    gl_FragColor = vec4(vec3(0.55, 0.60, 0.68), edge * 0.32);
  }`,
}

export function createGlobe(host: HTMLElement, options: { reduced: boolean; quality: Quality }) {
  const { reduced, quality } = options
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(quality.pixelRatio)
  host.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 20)
  camera.position.set(0, .2, 4)
  camera.lookAt(0, 0, 0)
  const globe = new THREE.Group()
  scene.add(globe)

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 64), new THREE.ShaderMaterial({ ...sphereShader }))
  // The shading is computed in view space, so it must follow the camera and not the spinning globe.
  const shell = new THREE.Group()
  scene.add(shell)
  shell.add(body)
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.1, 48, 48), new THREE.ShaderMaterial({ ...haloShader, transparent: true, side: THREE.BackSide, depthWrite: false }))
  scene.add(halo)

  // Land dots: one instanced disc per dot, lying flat on the surface, so they squash into ellipses towards the rim.
  const dots = landDots(quality.spacing)
  const radius = quality.spacing * Math.PI / 180 * .41
  const discs = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14), new THREE.MeshBasicMaterial({ color: 0x15171c, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), dots.length)
  const place = new THREE.Object3D()
  const up = new THREE.Vector3(0, 0, 1)
  dots.forEach(({ lat, lon }, i) => {
    const normal = toVector(lat, lon)
    place.position.copy(normal).multiplyScalar(1.0015)
    place.quaternion.setFromUnitVectors(up, normal)
    place.scale.setScalar(radius)
    place.updateMatrix()
    discs.setMatrixAt(i, place.matrix)
  })
  discs.instanceMatrix.needsUpdate = true
  globe.add(discs)

  const arcs: Arc[] = []
  const dotGeometry = new THREE.SphereGeometry(.014, 10, 10)
  function curve(a: THREE.Vector3, from: THREE.Vector3) {
    let b = from
    if (a.clone().add(b).length() < .25) b = b.clone().add(new THREE.Vector3(0, .35, 0)).normalize() // opposite points have no unique great circle
    const angle = Math.min(a.angleTo(b), 3.0)
    const sin = Math.sin(angle) || 1
    const points: THREE.Vector3[] = []
    for (let i = 0; i <= 56; i++) {
      const t = i / 56
      const spot = a.clone().multiplyScalar(Math.sin((1 - t) * angle) / sin).add(b.clone().multiplyScalar(Math.sin(t * angle) / sin))
      points.push(spot.normalize().multiplyScalar(1.006 + Math.sin(Math.PI * t) * (.05 + .28 * angle / Math.PI)))
    }
    return points
  }
  function addArc(from: Place, to: Place, live: boolean) {
    const a = toVector(from.lat, from.lon), b = toVector(to.lat, to.lon)
    const points = curve(a, b)
    const color = live ? LIVE : SAMPLE
    const geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), TUBULAR, live ? .0075 : .0052, 6, false)
    const line = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: live ? 1 : .72, depthWrite: false }))
    const ends = [a, b].map((spot, i) => {
      const end = new THREE.Mesh(dotGeometry, new THREE.MeshBasicMaterial({ color: i ? color : 0xffffff, transparent: true, opacity: 0, depthWrite: false }))
      end.position.copy(spot.clone().multiplyScalar(1.012))
      end.scale.setScalar(live ? 1.5 : 1.1)
      globe.add(end)
      return end
    })
    const head = new THREE.Mesh(dotGeometry, new THREE.MeshBasicMaterial({ color: live ? 0xffb21f : 0x7db0ff, transparent: true, opacity: 1, depthWrite: false }))
    head.scale.setScalar(live ? 1.9 : 1.3)
    globe.add(head, line)
    const indices = geometry.index!.count
    geometry.setDrawRange(0, reduced ? indices : 0)
    arcs.push({ line, points, indices, age: reduced ? DRAW : 0, bright: live ? 1 : .8, ends, head })
    while (arcs.length > quality.maxArcs) retire(arcs.shift()!)
  }
  function retire(arc: Arc) {
    globe.remove(arc.line, arc.head)
    arc.line.geometry.dispose();(arc.line.material as THREE.Material).dispose();(arc.head.material as THREE.Material).dispose()
    for (const end of arc.ends) { globe.remove(end);(end.material as THREE.Material).dispose() }
  }
  function resize() {
    const width = Math.max(200, host.clientWidth), height = Math.max(200, host.clientHeight)
    renderer.setSize(width, height, false)
    renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%'
    camera.aspect = width / height
    camera.position.z = width / height < 1 ? 5.2 : 4
    camera.updateProjectionMatrix()
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  // Start with Europe and Africa facing the viewer, as in the reference pictures.
  const FACE_LON = 22
  let tilt = .32, drag: { x: number; y: number } | undefined
  globe.rotation.set(tilt, (-90 - FACE_LON) * Math.PI / 180, 0)
  const down = (event: PointerEvent) => { drag = { x: event.clientX, y: event.clientY }; renderer.domElement.setPointerCapture(event.pointerId) }
  const move = (event: PointerEvent) => {
    if (!drag) return
    globe.rotation.y += (event.clientX - drag.x) * .006
    tilt = Math.max(-.8, Math.min(.8, tilt + (event.clientY - drag.y) * .004)); globe.rotation.x = tilt
    drag = { x: event.clientX, y: event.clientY }
  }
  const up2 = () => { drag = undefined }
  renderer.domElement.addEventListener('pointerdown', down); renderer.domElement.addEventListener('pointermove', move)
  renderer.domElement.addEventListener('pointerup', up2); renderer.domElement.addEventListener('pointercancel', up2)
  let frame = 0, last = performance.now(), stopped = false
  function tick(now: number) {
    if (stopped) return
    frame = requestAnimationFrame(tick)
    if (document.hidden) { last = now; return }
    const dt = Math.min(.1, (now - last) / 1000)
    last = now
    if (!reduced && !drag) globe.rotation.y -= dt * .045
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
      arc.ends.forEach((end, k) => { (end.material as THREE.MeshBasicMaterial).opacity = fade * (k === 0 ? Math.min(1, arc.age * 3) : drawn >= 1 ? 1 : 0) })
      if (arc.age > DRAW + HOLD + FADE) { retire(arc); arcs.splice(i, 1) }
    }
    renderer.render(scene, camera)
  }
  frame = requestAnimationFrame(tick)
  return {
    addArc, get arcs() { return arcs.length }, dotCount: dots.length,
    dispose() {
      stopped = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      for (const arc of arcs) retire(arc)
      renderer.domElement.removeEventListener('pointerdown', down); renderer.domElement.removeEventListener('pointermove', move)
      renderer.domElement.removeEventListener('pointerup', up2); renderer.domElement.removeEventListener('pointercancel', up2)
      renderer.dispose(); renderer.domElement.remove()
      body.geometry.dispose(); (body.material as THREE.Material).dispose(); halo.geometry.dispose(); (halo.material as THREE.Material).dispose()
      discs.geometry.dispose(); (discs.material as THREE.Material).dispose(); dotGeometry.dispose()
    },
  }
}
