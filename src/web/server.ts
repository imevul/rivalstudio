/**
 * Serves the core to a browser tab over a WebSocket on the local machine.
 *
 * The socket can change mouse settings, so it is locked down: loopback only,
 * same-origin only, and a per-launch token that only our own page receives.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { type WebSocket, WebSocketServer } from 'ws'
import type { RivalService } from '../core/service'
import { toRemoteError } from '../shared/protocol'

export const SOCKET_PATH = '/__rivalstudio/socket'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

export function createToken() {
  return randomBytes(24).toString('base64url')
}

function hostName(host: string | undefined) {
  if (!host) return null
  const match = host.match(/^(\[[^\]]+\]|[^:]+)(?::\d+)?$/)
  return match?.[1]?.toLowerCase() ?? null
}

/** True when the upgrade request comes from our own page on this machine. */
export function isTrustedRequest(headers: IncomingMessage['headers'], remoteAddress?: string) {
  const host = hostName(headers.host)
  if (!host || !LOOPBACK_HOSTS.has(host)) return false // blocks DNS rebinding
  const origin = headers.origin
  if (!origin) return false
  try {
    if (new URL(origin).host.toLowerCase() !== headers.host?.toLowerCase()) return false
  } catch {
    return false
  }
  if (remoteAddress !== undefined) {
    const address = remoteAddress.replace(/^::ffff:/, '')
    if (address !== '127.0.0.1' && address !== '::1') return false
  }
  return true
}

function sameToken(given: unknown, expected: string) {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function attachSocket(server: Server, service: RivalService, token: string) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 })

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = (request.url ?? '').split('?', 1)[0]
    if (path !== SOCKET_PATH) return // someone else's socket (e.g. Vite's HMR)
    if (!isTrustedRequest(request.headers, request.socket.remoteAddress)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    sockets.handleUpgrade(request, socket, head, (client) => serve(client, service, token))
  })

  return () => sockets.close()
}

function serve(socket: WebSocket, service: RivalService, token: string) {
  let authenticated = false
  let unsubscribe = () => {}
  const send = (message: unknown) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
  }

  socket.on('close', () => unsubscribe())
  socket.on('message', async (data) => {
    let message: { id?: unknown; type?: unknown; token?: unknown; name?: unknown; params?: unknown }
    try {
      message = JSON.parse(String(data))
    } catch {
      socket.close(1003, 'not json')
      return
    }

    if (!authenticated) {
      if (message.type !== 'auth' || !sameToken(message.token, token)) {
        socket.close(1008, 'unauthorized')
        return
      }
      authenticated = true
      unsubscribe = service.subscribe((state) => send({ type: 'state', state }))
      send({ type: 'ready', state: service.state })
      return
    }

    try {
      const result = await service.invoke(message.name, message.params)
      send({ type: 'result', id: message.id, ok: true, result })
    } catch (error) {
      send({ type: 'result', id: message.id, ok: false, error: toRemoteError(error) })
    }
  })
}
