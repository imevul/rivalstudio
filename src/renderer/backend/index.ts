import {
  BackendError,
  DEFAULT_APP_STATE,
  type OperationName,
  type OperationParams,
  type OperationResult,
  type RemoteError,
  type ServiceState,
  type Transport,
} from '../../shared/protocol'

type Reply = { ok: true; result: unknown } | { ok: false; error: RemoteError }

interface PreloadApi {
  invoke(name: string, params: unknown): Promise<Reply>
  subscribe(listener: (state: ServiceState) => void): () => void
}

declare global {
  interface Window {
    rivalstudio?: PreloadApi
  }
}

/** Inside Electron: the preload script relays to the main process. */
function ipcTransport(api: PreloadApi): Transport {
  return {
    async invoke(name, params) {
      const reply = await api.invoke(name, params)
      if (!reply.ok) throw new BackendError(reply.error)
      return reply.result as never
    },
    subscribe: (listener) => api.subscribe(listener),
  }
}

/** In a browser tab: a WebSocket to the local server that hosts the core. */
function socketTransport(token: string): Transport {
  const listeners = new Set<(state: ServiceState) => void>()
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  let nextId = 1
  let socket: WebSocket | null = null
  let ready: Promise<WebSocket> | null = null

  const down = (message: string) => {
    for (const entry of pending.values()) {
      entry.reject(new BackendError({ code: 'DISCONNECTED', message }))
    }
    pending.clear()
    socket = null
    ready = null
  }

  const connect = () => {
    ready ??= new Promise<WebSocket>((resolve, reject) => {
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
      const ws = new WebSocket(`${scheme}://${location.host}/__rivalstudio/socket`)
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }))
      ws.onmessage = (event) => {
        const message = JSON.parse(String(event.data))
        if (message.type === 'ready') {
          socket = ws
          for (const listener of listeners) listener(message.state)
          resolve(ws)
        } else if (message.type === 'state') {
          for (const listener of listeners) listener(message.state)
        } else if (message.type === 'result') {
          const entry = pending.get(message.id)
          pending.delete(message.id)
          if (message.ok) entry?.resolve(message.result)
          else entry?.reject(new BackendError(message.error))
        }
      }
      ws.onclose = () => {
        reject(new BackendError({ code: 'DISCONNECTED', message: 'Lost the local server.' }))
        down('Lost the connection to the local server.')
        for (const listener of listeners) {
          listener({
            phase: 'failed',
            message: 'Lost the connection to the local RivalStudio server.',
            detail: 'Restart it, then reload this page.',
            app: DEFAULT_APP_STATE,
            external: null,
          })
        }
      }
    })
    return ready
  }

  return {
    async invoke(name, params) {
      const ws = socket ?? (await connect())
      const id = nextId++
      return new Promise<never>((resolve, reject) => {
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
        ws.send(JSON.stringify({ id, name, params }))
      })
    },
    subscribe(listener) {
      listeners.add(listener)
      void connect().catch(() => {})
      return () => listeners.delete(listener)
    },
  }
}

function createTransport(): Transport {
  if (window.rivalstudio) return ipcTransport(window.rivalstudio)
  const token = document.querySelector<HTMLMetaElement>('meta[name="rivalstudio-token"]')?.content
  return socketTransport(token ?? '')
}

const transport = createTransport()

export const backend = {
  invoke: <N extends OperationName>(name: N, params: OperationParams<N>) =>
    transport.invoke(name, params) as Promise<OperationResult<N>>,
  subscribe: (listener: (state: ServiceState) => void) => transport.subscribe(listener),
}
