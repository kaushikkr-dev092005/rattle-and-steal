import { useEffect, useRef, type RefObject } from 'react'

type View = { x: number; y: number; refresh?: () => void }
const vertex = `#version 300 es
in vec3 surface;
uniform vec4 placement;
uniform vec2 view;
out vec2 uv;
void main() {
  uv = surface.xy;
  vec2 screen = placement.xy + uv * placement.zw;
  vec2 clip = vec2(screen.x * 2.0 - 1.0, 1.0 - screen.y * 2.0);
  float depth = surface.z;
  float w = 1.1 - depth * 0.2;
  vec2 parallax = view * (0.006 + depth * 0.029);
  gl_Position = vec4(clip * w + parallax, (0.42 - depth) * 0.18, w);
}`
const fragment = `#version 300 es
precision mediump float;
uniform sampler2D artwork;
in vec2 uv;
out vec4 color;
void main() { color = texture(artwork, uv); }`

function surfaceMesh() {
  const nx = 76, ny = 47
  const vertices: number[] = []
  function depth(x: number, y: number) {
    const volume = (cx: number, cy: number, sx: number, sy: number) => Math.max(0, 1 - Math.hypot((x - cx) / sx, (y - cy) / sy))
    const table = volume(.68, .93, .65, .31) * .86
    const parcels = Math.max(volume(.65, .48, .22, .42), volume(.44, .64, .135, .31), volume(.84, .60, .22, .3)) * .79
    return .11 + Math.min(.87, table + parcels)
  }
  function point(col: number, row: number) {
    const x = col / nx, y = row / ny
    vertices.push(x, y, depth(x, y))
  }
  for (let row = 0; row < ny; row++) for (let col = 0; col < nx; col++) {
    point(col, row); point(col + 1, row); point(col + 1, row + 1)
    point(col, row); point(col + 1, row + 1); point(col, row + 1)
  }
  return new Float32Array(vertices)
}
function shader(gl: WebGL2RenderingContext, type: number, source: string) {
  const part = gl.createShader(type)
  if (!part) return null
  gl.shaderSource(part, source)
  gl.compileShader(part)
  if (gl.getShaderParameter(part, gl.COMPILE_STATUS)) return part
  gl.deleteShader(part)
  return null
}
export function TitleScene({ view }: { view: RefObject<View> }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current
    const gl = element?.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power' })
    if (!element || !gl) return
    const vs = shader(gl, gl.VERTEX_SHADER, vertex)
    const fs = shader(gl, gl.FRAGMENT_SHADER, fragment)
    const program = gl.createProgram()
    if (!vs || !fs || !program) return
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      return
    }
    gl.useProgram(program)
    const mesh = surfaceMesh()
    const buffer = gl.createBuffer()
    const texture = gl.createTexture()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'surface')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0)
    const placement = gl.getUniformLocation(program, 'placement')
    const eye = gl.getUniformLocation(program, 'view')
    const artwork = new Image()
    let frame = 0
    let uploaded = false
    function draw() {
      frame = 0
      if (!uploaded || gl!.isContextLost()) return
      const width = element!.clientWidth
      const height = element!.clientHeight
      if (!width || !height) return
      const mobile = width <= 610
      const ratio = artwork.naturalWidth / artwork.naturalHeight
      const p = mobile ? .77 : width <= 850 ? .60 : .5
      const photoHeight = mobile ? Math.max(550, innerHeight * .77) : Math.max(height, width / ratio)
      const photoWidth = photoHeight * ratio
      const dpr = Math.min(1.25, devicePixelRatio)
      const pixelWidth = Math.ceil(width * dpr), pixelHeight = Math.ceil(height * dpr)
      if (element!.width !== pixelWidth || element!.height !== pixelHeight) {
        element!.width = pixelWidth; element!.height = pixelHeight
      }
      gl!.viewport(0, 0, pixelWidth, pixelHeight)
      gl!.clear(gl!.COLOR_BUFFER_BIT)
      gl!.uniform4f(placement, (width - photoWidth) * p / width, mobile ? 0 : (height - photoHeight) * .5 / height, photoWidth / width, photoHeight / height)
      gl!.uniform2f(eye, view.current.x, -view.current.y)
      gl!.drawArrays(gl!.TRIANGLES, 0, mesh.length / 3)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(draw) }
    view.current.refresh = schedule
    artwork.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, artwork)
      gl.generateMipmap(gl.TEXTURE_2D)
      uploaded = true
      schedule()
    }
    artwork.src = '/assets/workshop.webp'
    const size = new ResizeObserver(schedule)
    size.observe(element)
    return () => {
      view.current.refresh = undefined
      artwork.onload = null
      cancelAnimationFrame(frame)
      size.disconnect()
      gl.deleteTexture(texture)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [view])
  return <canvas className="title-art-canvas" ref={canvas} aria-hidden="true"/>
}
