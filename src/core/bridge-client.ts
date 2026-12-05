/**
 * Talks to one long-lived `rivalstudio_bridge.py serve` process: a JSON request
 * per line on its stdin, a JSON response or event per line on its stdout.
 */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { BackendError, type RemoteError } from '../shared/protocol'

export interface BridgeClientOptions {
  /** Interpreter plus leading arguments. */
  command: string[]
  bridgePath: string
  env: NodeJS.ProcessEnv
  onEvent: (event: string, payload: Record<string, unknown>) => void
  /** Called once when the process is gone, expected or not. */
  onExit: (reason: string) => void
  timeoutMs?: number
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

export class BridgeClient {
  private child: ChildProcessWithoutNullStreams | null = null
  private readonly pending = new Map<number, Pending>()
  private nextId = 1
  private stderrTail = ''
  private closed = false

  constructor(private readonly options: BridgeClientOptions) {}

  start() {
    const [command, ...args] = this.options.command
    if (!command) throw new Error('No Python interpreter to run the bridge with')
    const child = spawn(command, [...args, '-u', this.options.bridgePath, 'serve'], {
      env: this.options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = child

    createInterface({ input: child.stdout }).on('line', (line) => this.onLine(line))
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-2000)
    })
    child.stdin.on('error', () => {
      // The process went away mid-write; `exit` reports it.
    })
    child.on('error', (error) => this.finish(`could not start: ${error.message}`))
    child.on('exit', (code, signal) => {
      const how = signal ? `signal ${signal}` : `exit code ${code}`
      const tail = this.stderrTail.trim()
      this.finish(tail ? `${how}\n${tail}` : how)
    })
  }

  request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const child = this.child
    if (!child || this.closed) {
      return Promise.reject(
        new BackendError({ code: 'BRIDGE_DOWN', message: 'The rivalcfg helper is not running.' }),
      )
    }
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(
          new BackendError({
            code: 'TIMEOUT',
            message: 'The mouse did not answer in time.',
            hint: 'Unplug it and plug it back in, then try again.',
          }),
        )
      }, this.options.timeoutMs ?? 20_000)
      this.pending.set(id, { resolve, reject, timer })
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
    })
  }

  stop() {
    if (this.closed) return
    this.closed = true
    this.child?.stdin.end()
    const child = this.child
    // Closing stdin ends the bridge's read loop; the kill is only a backstop.
    setTimeout(() => child?.kill(), 500).unref()
    this.rejectAll('The rivalcfg helper was stopped.')
  }

  private onLine(line: string) {
    let message: Record<string, unknown>
    try {
      message = JSON.parse(line) as Record<string, unknown>
    } catch {
      return
    }
    if (typeof message.event === 'string') {
      this.options.onEvent(message.event, message)
      return
    }
    const entry = typeof message.id === 'number' ? this.pending.get(message.id) : undefined
    if (!entry || typeof message.id !== 'number') return
    this.pending.delete(message.id)
    clearTimeout(entry.timer)
    if (message.ok === true) entry.resolve(message.result)
    else entry.reject(new BackendError(asRemoteError(message.error)))
  }

  private finish(reason: string) {
    const wasClosed = this.closed
    this.closed = true
    this.rejectAll('The rivalcfg helper stopped unexpectedly.')
    if (!wasClosed) this.options.onExit(reason)
  }

  private rejectAll(message: string) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(new BackendError({ code: 'BRIDGE_DOWN', message }))
    }
    this.pending.clear()
  }
}

function asRemoteError(value: unknown): RemoteError {
  if (value && typeof value === 'object') {
    const { code, message, hint } = value as Record<string, unknown>
    if (typeof code === 'string' && typeof message === 'string') {
      return { code, message, ...(typeof hint === 'string' ? { hint } : {}) }
    }
  }
  return { code: 'INTERNAL', message: 'The rivalcfg helper sent an unreadable error.' }
}
