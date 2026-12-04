// Client-side "Heist of the Match" card. Drawn on a canvas in the browser. Nothing is rendered on a server.
export type HeistCard = { attacker: string; defender: string; gift: string; value: number; stolen: boolean; margin: number; winner?: string }
export const CARD_WIDTH = 1200
export const CARD_HEIGHT = 630

function fit(ctx: CanvasRenderingContext2D, text: string, width: number, size: number, weight = 700) {
  let px = size
  do { ctx.font = `${weight} ${px}px "Cormorant Garamond Variable", Georgia, serif`; px -= 2 } while (ctx.measureText(text).width > width && px > 18)
}
export function drawHeistCard(canvas: HTMLCanvasElement, card: HeistCard) {
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  const sky = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT)
  sky.addColorStop(0, '#2a0f16'); sky.addColorStop(.55, '#14202b'); sky.addColorStop(1, '#0f2a22')
  ctx.fillStyle = sky; ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  for (let i = 0; i < 70; i++) { ctx.fillStyle = `rgba(255,236,190,${.1 + (i % 5) * .05})`; ctx.beginPath(); ctx.arc((i * 173) % CARD_WIDTH, (i * 97) % CARD_HEIGHT, 1 + (i % 3), 0, 6.3); ctx.fill() }
  ctx.strokeStyle = '#d2b992'; ctx.lineWidth = 3; ctx.strokeRect(28, 28, CARD_WIDTH - 56, CARD_HEIGHT - 56)
  ctx.textAlign = 'center'; ctx.fillStyle = '#d2b992'
  ctx.font = '600 26px "DM Sans Variable", system-ui, sans-serif'
  ctx.fillText('HEIST OF THE MATCH', CARD_WIDTH / 2, 100)
  ctx.fillStyle = '#fff1d6'
  fit(ctx, `${card.attacker} ${card.stolen ? 'stole' : 'tried to steal'}`, 980, 78)
  ctx.fillText(`${card.attacker} ${card.stolen ? 'stole' : 'tried to steal'}`, CARD_WIDTH / 2, 210)
  ctx.fillStyle = '#ffd27a'
  fit(ctx, card.gift, 1000, 120)
  ctx.fillText(card.gift, CARD_WIDTH / 2, 345)
  ctx.fillStyle = '#fff1d6'
  fit(ctx, card.stolen ? `from ${card.defender}` : `but ${card.defender} held on`, 900, 58, 600)
  ctx.fillText(card.stolen ? `from ${card.defender}` : `but ${card.defender} held on`, CARD_WIDTH / 2, 430)
  ctx.fillStyle = '#d2b992'
  ctx.font = '600 32px "DM Sans Variable", system-ui, sans-serif'
  const close = card.margin < .08 ? 'A photo finish' : card.margin < .25 ? 'A close tug' : 'A decisive pull'
  ctx.fillText(`${close} · ${card.value > 0 ? '+' : ''}${card.value} points on the line`, CARD_WIDTH / 2, 500)
  ctx.font = '500 24px "DM Sans Variable", system-ui, sans-serif'
  ctx.fillStyle = 'rgba(255,241,214,.7)'
  ctx.fillText('Rattle & Steal · Shake it. Guess it. Steal it.', CARD_WIDTH / 2, 565)
  return true
}
export function saveCard(card: HeistCard) {
  const canvas = document.createElement('canvas')
  if (!drawHeistCard(canvas, card)) return
  canvas.toBlob(blob => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'heist-of-the-match.png'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }, 'image/png')
}
