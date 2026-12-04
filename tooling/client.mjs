import { randomUUID } from 'node:crypto'
import WebSocket from 'ws'

export const base = process.env.WORKSHOP_URL || 'http://localhost:8888'
export const endpoint = base.replace(/^http/, 'ws') + '/api/socket'
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
export class WorkshopClient {
  constructor(origin = base) {
    this.socket = new WebSocket(endpoint, { origin })
    this.queue = []
    this.socket.on('message', data => {
      const message = JSON.parse(data.toString())
      this.queue.push(message)
      if (message.type === 'ROOM_STATE') this.room = message.room
      if (message.type === 'SESSION') this.session = message
      if (message.type === 'CLOCK') this.send({ type: 'CLOCK_ACK', nonce: message.nonce })
    })
    this.socket.on('error', error => { this.error = error })
  }
  send(message, id = randomUUID()) {
    this.socket.send(JSON.stringify({ ...message, v: 1, id }))
  }
  async wait(type, predicate = () => true, timeout = 6000) {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (this.error) throw this.error
      const index = this.queue.findIndex(message => message.type === type && predicate(message))
      if (index >= 0) return this.queue.splice(index, 1)[0]
      await pause(17)
    }
    throw new Error('Timed out waiting for ' + type)
  }
  close() { this.socket.close() }
}
