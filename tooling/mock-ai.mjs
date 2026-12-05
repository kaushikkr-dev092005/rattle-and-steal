// A stand-in for the Netlify AI Function, used to exercise the real AI code path locally without a gateway or credits.
// Start the server with:  AI_MODE=function AI_FUNCTION_URL=http://localhost:9911/ AI_PROXY_SECRET=<32+ chars>
// and run this file with the same AI_PROXY_SECRET. It answers theme requests with a "90s" pack and banter requests with tagged lines.
import { createServer } from 'node:http'

const secret = process.env.AI_PROXY_SECRET
if (!secret || secret.length < 32) { console.error('Set AI_PROXY_SECRET (32+ characters).'); process.exit(1) }
const names = ['Walkman', 'Rubik Cube', 'Tamagotchi', 'Mixtape', 'Slap Bracelet', 'Lava Lamp', 'Pogs', 'Jelly Shoes', 'Scrunchie', 'Troll Doll', 'Floppy Disk', 'Pet Rock']
const materials = ['metal', 'glass', 'wood', 'metal', 'plush', 'glass', 'paper', 'plush', 'plush', 'wood', 'metal', 'stone']
const pack = { gifts: names.map((name, i) => ({ name, clue: 'A ' + materials[i] + ' rattle number ' + (i + 1), material: materials[i], massClass: 'medium', hollowness: .4, pieces: 1 + (i % 6) })) }
const events = ['shake', 'reveal', 'steal', 'stealWin', 'stealLoss', 'win', 'lose', 'bluffTruth', 'bluffLie']
const banter = Object.fromEntries(events.map(event => [event, event.startsWith('bluff')
  ? ['Mock claim: it was {sound}, trust me.', 'Mock claim two about {sound}.'] : ['Mock ' + event + ' line one.', 'Mock ' + event + ' line two.']]))
let calls = 0
createServer((request, response) => {
  if (request.method !== 'POST' || request.headers['x-ai-proxy-secret'] !== secret) { response.writeHead(403).end(); return }
  let body = ''
  request.on('data', chunk => { body += chunk })
  request.on('end', () => {
    const { system = '', user = '' } = JSON.parse(body || '{}')
    calls++
    const text = JSON.stringify(system.includes('{"gifts"') ? pack : banter)
    console.log('mock-ai call', calls, system.includes('{"gifts"') ? 'pack for ' + user.slice(0, 40) : 'banter')
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ text, inputTokens: 120, outputTokens: 300 }))
  })
}).listen(9911, () => console.log('mock AI listening on 9911'))
