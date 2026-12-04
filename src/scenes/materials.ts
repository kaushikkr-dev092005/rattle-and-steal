import { CanvasTexture, SRGBColorSpace, RepeatWrapping } from 'three'

export const wrappings = [
  { name: 'Cranberry', paper: '#882b35', ink: '#e3a68d', ribbon: '#c39753', width: 1.10, height: .94, depth: .98 },
  { name: 'Evergreen', paper: '#22483c', ink: '#b19c62', ribbon: '#c5a368', width: .99, height: 1.15, depth: .96 },
  { name: 'Gingerbread', paper: '#b28755', ink: '#f4d3a0', ribbon: '#771f33', width: 1.24, height: .71, depth: .92 },
  { name: 'Winter ivory', paper: '#deccaa', ink: '#8c6b4b', ribbon: '#2a5141', width: .87, height: .94, depth: .86 },
  { name: 'Mulled wine', paper: '#622836', ink: '#d89965', ribbon: '#b19264', width: 1.04, height: .64, depth: 1.03 },
] as const
function image(size: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  paint(ctx)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}
export const paperMaps = wrappings.map(({ paper, ink }, index) => image(256, ctx => {
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 17000; i++) {
    ctx.fillStyle = Math.random() < .5 ? 'rgba(0,0,0,.09)' : 'rgba(255,245,205,.08)'
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 1)
  }
  ctx.strokeStyle = ink
  ctx.fillStyle = ink
  ctx.globalAlpha = .37
  for (let row = -1; row < 5; row++) for (let col = -1; col < 5; col++) {
    const x = col * 64 + (row % 2) * 32
    const y = row * 64 + 24
    if (index === 1) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(.45)
      ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(0, -14)
      for (let i = -10; i <= 8; i += 6) { ctx.moveTo(-9, i + 7); ctx.lineTo(0, i); ctx.lineTo(9, i + 7) }
      ctx.stroke(); ctx.restore()
    } else if (index === 4) {
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke()
      ctx.fillRect(x - 1, y - 1, 2, 2)
    } else {
      for (let arm = 0; arm < 6; arm++) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(arm * Math.PI / 3)
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 11); ctx.moveTo(-3, 7); ctx.lineTo(0, 9); ctx.lineTo(3, 7); ctx.stroke(); ctx.restore()
      }
    }
    ctx.beginPath(); ctx.arc(x + 24, y + 14, 1.8, 0, Math.PI * 2); ctx.fill()
  }
}))
export const wood = image(512, ctx => {
  const gradient = ctx.createLinearGradient(0, 0, 0, 512)
  gradient.addColorStop(0, '#5c321f'); gradient.addColorStop(.43, '#9a5a2e'); gradient.addColorStop(.62, '#754020'); gradient.addColorStop(1, '#58321f')
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 512, 512)
  ctx.lineWidth = .7
  for (let i = 0; i < 1500; i++) {
    const x = Math.random() * 650 - 80
    const y = Math.random() * 512
    const len = 70 + Math.random() * 480
    ctx.strokeStyle = Math.random() < .6 ? 'rgba(31,10,3,.24)' : 'rgba(244,171,95,.22)'
    ctx.beginPath(); ctx.moveTo(x, y)
    ctx.bezierCurveTo(x + len * .35, y + Math.sin(y * .07) * 7, x + len * .7, y - Math.cos(y * .05) * 5, x + len, y + Math.random() * 2)
    ctx.stroke()
  }
  for (let i = 0; i < 6; i++) {
    const y = (i + 1) * 73
    ctx.fillStyle = 'rgba(20,7,3,.64)'; ctx.fillRect(0, y, 512, 2)
    ctx.fillStyle = 'rgba(249,187,116,.2)'; ctx.fillRect(0, y + 2, 512, 1)
  }
})
wood.wrapS = wood.wrapT = RepeatWrapping
export const runner = image(128, ctx => {
  ctx.fillStyle = '#65202d'; ctx.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = Math.random() < .5 ? '#86374563' : '#280c16a1'
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 2.5)
  }
  ctx.fillStyle = '#b58d52'
  for (const x of [5, 9, 117, 121]) ctx.fillRect(x, 0, 1.2, 128)
})
export const boardShadow = image(64, ctx => {
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 32)
  g.addColorStop(0, '#100805')
  g.addColorStop(.57, '#100805bd')
  g.addColorStop(1, '#10080500')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
})
export function shippingTag(destination: string) {
  return image(128, ctx => {
    ctx.fillStyle = '#d8b884'; ctx.fillRect(0, 0, 128, 128)
    ctx.strokeStyle = '#89603d'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, 112, 112)
    ctx.textAlign = 'center'; ctx.fillStyle = '#77472d'; ctx.font = '29px Georgia'; ctx.fillText('✧', 64, 49)
    ctx.font = '14px Georgia'; ctx.fillText('WORKSHOP', 64, 72)
    ctx.font = '11px Georgia'; ctx.fillText(destination.toUpperCase(), 64, 93, 100)
  })
}
