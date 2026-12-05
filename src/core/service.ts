/**
 * The app's backend, independent of any shell: finds rivalcfg, keeps the bridge
 * running, and answers the fixed list of operations in `shared/protocol`.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  BackendError,
  type Device,
  DevicesSchema,
  HelloSchema,
  isOperationName,
  type OperationName,
  Operations,
  type ProfilesState,
  type ServiceState,
  type SettingValues,
} from '../shared/protocol'
import {
  autostartFile,
  desktopEntry,
  installLoginBridge,
  isAutostartEnabled,
  loginBridgeFile,
  setAutostart,
} from './autostart'
import { BridgeClient } from './bridge-client'
import { bridgeProbe, type Candidate, locateRivalcfg } from './locate-rivalcfg'
import { configDir, ProfileStore } from './profile-store'

export interface ServiceOptions {
  bridgePath: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  /** Where profiles are kept. Default: the user's config folder. */
  profilesFile?: string
  /** Told when lighting was re-sent to a mouse that connected. */
  onRestore?: (device: string, result: unknown) => void
}

const MAX_RESTARTS = 3
const RESTORE_ATTEMPTS = 5

export class RivalService {
  private current: ServiceState = { phase: 'starting' }
  private readonly listeners = new Set<(state: ServiceState) => void>()
  private client: BridgeClient | null = null
  private python: Candidate | null = null
  private demo: string | null
  private restarts = 0
  /** Bumped on every (re)start so answers from an old bridge are ignored. */
  private generation = 0
  private readonly env: NodeJS.ProcessEnv
  private readonly platform: NodeJS.Platform
  private readonly profilesFile: string
  private store = new ProfileStore(null)
  /** Devices seen since the bridge started, to notice a (re)connect. */
  private connected = new Set<string>()

  constructor(private readonly options: ServiceOptions) {
    this.env = options.env ?? process.env
    this.platform = options.platform ?? process.platform
    this.demo = firstDeviceId(this.env.RIVALSTUDIO_DEMO)
    this.profilesFile =
      options.profilesFile ?? join(configDir(this.env, this.platform), 'profiles.json')
  }

  get state() {
    return this.current
  }

  subscribe(listener: (state: ServiceState) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async start() {
    this.restarts = 0
    this.python = null
    await this.boot()
  }

  stop() {
    this.generation++
    this.client?.stop()
    this.client = null
  }

  /** Runs one operation. `name` and `params` are untrusted. */
  async invoke(name: unknown, params: unknown): Promise<unknown> {
    if (!isOperationName(name)) {
      throw new BackendError({ code: 'UNKNOWN_OPERATION', message: 'Unknown operation.' })
    }
    const operation = Operations[name]
    const input = operation.params.parse(params ?? {})
    const result = await this.run(name, input as Record<string, unknown>)
    return operation.result.parse(result)
  }

  private async run(name: OperationName, params: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case 'state':
        return this.current
      case 'retry':
        await this.start()
        return null
      case 'setDemo':
        this.demo = (params.device as string | null) ?? null
        this.restarts = 0
        await this.boot()
        return null
      case 'profiles':
        return this.profilesState(params.device as string)
      case 'profileSave': {
        const {
          device,
          id,
          name: title,
          values,
        } = params as {
          device: string
          id?: string
          name: string
          values: SettingValues
        }
        this.store.save(device, { id, name: title, values })
        return this.profilesState(device)
      }
      case 'profileDelete':
        this.store.delete(params.device as string, params.id as string)
        return this.profilesState(params.device as string)
      case 'profileActivate':
        this.store.activate(params.device as string, params.id as string | null)
        return this.profilesState(params.device as string)
      case 'setRestore':
        this.store.setRestore(params.device as string, params.enabled as boolean)
        return this.profilesState(params.device as string)
      case 'setAutostart':
        this.writeAutostart(params.enabled as boolean)
        return this.profilesState(params.device as string)
      default: {
        if (!this.client || this.current.phase !== 'ready') {
          throw new BackendError({
            code: 'NOT_READY',
            message: 'rivalcfg is not available right now.',
          })
        }
        const result = await this.client.request(name, params)
        if (name === 'apply') this.rememberApplied(params, result)
        if (name === 'reset') this.store.forget(params.device as string)
        return result
      }
    }
  }

  /** Autostart only makes sense for real mice with profiles on disk, on Linux. */
  private get autostartSupported() {
    // A Flatpak cannot add a login entry on the host, nor would its Python exist there.
    if (this.env.FLATPAK_ID) return false
    return this.platform === 'linux' && this.store.file !== null && this.python !== null
  }

  private profilesState(device: string): ProfilesState {
    const entry = this.store.entry(device)
    return {
      profiles: entry.profiles,
      activeId: entry.activeId,
      restoreOnConnect: entry.restoreOnConnect,
      last: entry.last,
      persistent: this.store.file !== null,
      autostart: {
        supported: this.autostartSupported,
        enabled: this.autostartSupported && isAutostartEnabled(autostartFile(this.env)),
      },
    }
  }

  private writeAutostart(enabled: boolean) {
    if (!this.autostartSupported || !this.python || !this.store.file) {
      throw new BackendError({
        code: 'UNSUPPORTED',
        message: 'Restoring at login is not available here.',
      })
    }
    const content = enabled
      ? desktopEntry(
          this.python.command,
          installLoginBridge(this.options.bridgePath, loginBridgeFile(this.env)),
          this.store.file,
        )
      : null
    setAutostart(autostartFile(this.env), content)
  }

  /** Keeps the login entry's copy of the bridge in step with this version of the app. */
  private refreshLoginBridge() {
    const target = loginBridgeFile(this.env)
    if (!this.autostartSupported || !existsSync(target)) return
    if (!isAutostartEnabled(autostartFile(this.env))) return
    try {
      installLoginBridge(this.options.bridgePath, target)
    } catch {
      // The old copy keeps working; it is refreshed on the next start.
    }
  }

  private rememberApplied(params: Record<string, unknown>, result: unknown) {
    const applied = (result as { applied?: unknown }).applied
    const values = params.values as SettingValues
    if (!Array.isArray(applied)) return
    const sent: SettingValues = {}
    for (const name of applied) {
      const value = values[name as string]
      // Actions ("run now") are not state; they are sent as `true`.
      if (value !== undefined && value !== true) sent[name as string] = value
    }
    try {
      this.store.remember(params.device as string, sent)
    } catch {
      // Not being able to write the profile file must never fail an apply.
    }
  }

  /**
   * Re-sends lighting. A mouse that was just plugged in may not be openable
   * for a moment (the system is still setting its permissions), so try a few times.
   */
  private async restore(client: BridgeClient, device: string, values: SettingValues) {
    for (let attempt = 0; attempt < RESTORE_ATTEMPTS; attempt++) {
      try {
        const result = await client.request('restore', { device, values })
        this.options.onRestore?.(device, result)
        return
      } catch (error) {
        const retry =
          error instanceof BackendError &&
          ['DEVICE_OPEN_FAILED', 'DEVICE_NOT_FOUND', 'DEVICE_IO'].includes(error.code)
        if (!retry || attempt === RESTORE_ATTEMPTS - 1) {
          this.options.onRestore?.(device, { error: String(error) })
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 700))
      }
    }
  }

  /** Re-sends lighting to mice that just appeared and asked for it. */
  private noticeDevices(devices: Device[], client: BridgeClient) {
    const now = new Set(devices.map((device) => device.id))
    for (const id of now) {
      if (this.connected.has(id)) continue
      const entry = this.store.entry(id)
      if (!entry.restoreOnConnect) continue
      void this.restore(client, id, entry.last)
    }
    this.connected = now
  }

  private bridgeEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...this.env, PYTHONIOENCODING: 'utf-8' }
    // Simulation must be an explicit choice made in this app, never inherited.
    delete env.RIVALCFG_PROFILE
    delete env.RIVALSTUDIO_DEMO
    // RIVALSTUDIO_FORCE_DRY keeps every bridge simulated, demo or not: used by
    // development and tests so nothing can reach a mouse that is plugged in.
    if (this.demo || this.env.RIVALSTUDIO_FORCE_DRY) env.RIVALCFG_DRY = '1'
    else delete env.RIVALCFG_DRY
    if (this.demo) env.RIVALSTUDIO_DEMO = this.demo
    return env
  }

  private async boot() {
    const generation = ++this.generation
    this.client?.stop()
    this.client = null
    this.set({ phase: 'starting' })

    const env = this.bridgeEnv()
    if (!this.python) {
      const located = await locateRivalcfg({
        env: this.env,
        platform: this.platform,
        probe: bridgeProbe(this.options.bridgePath, env),
      })
      if (generation !== this.generation) return
      if (!located.found) {
        this.set({
          phase: 'no-rivalcfg',
          attempts: located.attempts,
          standalone: located.standalone,
          platform: this.platform,
        })
        return
      }
      this.python = located.found
    }

    let devices: Device[] = []
    const client = new BridgeClient({
      command: this.python.command,
      bridgePath: this.options.bridgePath,
      env,
      onEvent: (event, payload) => {
        if (generation !== this.generation || event !== 'devices') return
        const parsed = DevicesSchema.safeParse(payload)
        if (!parsed.success) return
        devices = parsed.data.devices
        if (this.current.phase === 'ready') {
          this.noticeDevices(devices, client)
          this.set({ ...this.current, devices })
        }
      },
      onExit: (reason) => {
        if (generation !== this.generation) return
        this.client = null
        if (this.restarts < MAX_RESTARTS) {
          this.restarts++
          setTimeout(() => {
            if (generation === this.generation) void this.boot()
          }, 400 * this.restarts)
          return
        }
        this.set({
          phase: 'failed',
          message: 'The rivalcfg helper keeps stopping.',
          detail: reason,
        })
      },
    })

    try {
      client.start()
      this.client = client
      const hello = HelloSchema.parse(await client.request('hello'))
      const listed = DevicesSchema.parse(await client.request('devices'))
      if (generation !== this.generation) return
      devices = listed.devices
      // Simulated mice keep their profiles in memory only, unless a file was asked for.
      const file = this.options.profilesFile ?? (hello.dryRun ? null : this.profilesFile)
      if (this.store.file !== file) this.store = new ProfileStore(file)
      this.refreshLoginBridge()
      this.connected = new Set()
      this.noticeDevices(devices, client)
      this.set({ phase: 'ready', hello, devices, demo: this.demo })
    } catch (error) {
      if (generation !== this.generation) return
      client.stop()
      this.client = null
      this.set({
        phase: 'failed',
        message: 'Could not start the rivalcfg helper.',
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  private set(state: ServiceState) {
    this.current = state
    for (const listener of this.listeners) listener(state)
  }
}

function firstDeviceId(value: string | undefined) {
  const match = value?.toLowerCase().match(/[0-9a-f]{4}:[0-9a-f]{4}/)
  return match ? match[0] : null
}
