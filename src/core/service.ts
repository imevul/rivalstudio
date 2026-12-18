/**
 * The app's backend, independent of any shell: finds rivalcfg, keeps the bridge
 * running, and answers the fixed list of operations in `shared/protocol`.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  ApplyResultSchema,
  type AppSettings,
  type AppState,
  BackendError,
  DescriptionSchema,
  type Device,
  DevicesSchema,
  type ExternalApply,
  HelloSchema,
  isOperationName,
  type OperationName,
  Operations,
  type ProfileStep,
  type ProfileStepResult,
  type ProfilesState,
  type ServicePhase,
  type ServiceState,
  type SettingValues,
} from '../shared/protocol'
import { accentValues, leftClickLost, profileValues } from '../shared/values'
import type { AccentSource } from './accent'
import {
  appLoginEntry,
  appLoginFile,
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
import { SettingsStore } from './settings-store'

export interface ServiceOptions {
  bridgePath: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  /** Where profiles are kept. Default: the user's config folder. */
  profilesFile?: string
  /** Told when lighting was re-sent to a mouse that connected. */
  onRestore?: (device: string, result: unknown) => void
  /** Where the app's own settings are kept. Default: the user's config folder. */
  settingsFile?: string
  /** Where the desktop's accent colour comes from. Without it there is no colour sync. */
  accentSource?: AccentSource
  /** What the shell around the core can do. A browser tab leaves this out. */
  shell?: {
    tray: boolean
    /** The command that starts this app, for a login entry; `null` when there is none. */
    loginCommand: readonly string[] | null
    /** The command a person types to start this app, for the profile commands shown in Settings. */
    launchCommand?: readonly string[] | null
  }
}

const MAX_RESTARTS = 3
const RESTORE_ATTEMPTS = 5

export class RivalService {
  private current: ServiceState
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
  private readonly settings: SettingsStore
  private accentColor: string | null = null
  private stopAccentWatch: (() => void) | null = null
  private external: ExternalApply | null = null
  /** Writes the core makes on its own run one after another. */
  private queue: Promise<void> = Promise.resolve()

  constructor(private readonly options: ServiceOptions) {
    this.env = options.env ?? process.env
    this.platform = options.platform ?? process.platform
    this.demo = firstDeviceId(this.env.RIVALSTUDIO_DEMO)
    const folder = configDir(this.env, this.platform)
    this.profilesFile = options.profilesFile ?? join(folder, 'profiles.json')
    // Development and tests (forced dry-run) leave the real settings file alone.
    this.settings = new SettingsStore(
      options.settingsFile ??
        (this.env.RIVALSTUDIO_FORCE_DRY ? null : join(folder, 'settings.json')),
    )
    this.accentColor = options.accentSource?.read() ?? null
    this.current = { phase: 'starting', app: this.appState(), external: null }
  }

  private get loginCommand() {
    return this.options.shell?.loginCommand ?? null
  }

  private appState(): AppState {
    return {
      settings: this.settings.value,
      accent: { available: this.accentColor !== null, color: this.accentColor },
      shell: {
        tray: this.options.shell?.tray ?? false,
        loginStart: this.loginCommand !== null && this.platform === 'linux',
        launch: this.options.shell?.launchCommand?.map(shellQuote).join(' ') ?? null,
      },
    }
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
    this.watchAccent()
    this.refreshLoginEntry()
    await this.boot()
  }

  stop() {
    this.generation++
    this.stopAccentWatch?.()
    this.stopAccentWatch = null
    this.client?.stop()
    this.client = null
  }

  private watchAccent() {
    const source = this.options.accentSource
    if (!source || this.stopAccentWatch) return
    this.stopAccentWatch = source.watch(() => {
      const color = source.read()
      if (color === this.accentColor) return
      this.accentColor = color
      this.touch()
      this.syncAccent()
    })
  }

  /** The app may have moved since the login entry was written (an AppImage often does). */
  private refreshLoginEntry() {
    if (!this.settings.value.startHidden || !this.loginCommand) return
    try {
      setAutostart(appLoginFile(this.env), appLoginEntry(this.loginCommand))
    } catch {
      // The old entry stays; nothing else depends on it.
    }
  }

  private async changeSettings(change: Partial<AppSettings>) {
    const before = this.settings.value
    const next = { ...before, ...change }
    if (!this.options.shell?.tray) next.background = false
    if (!next.background || !this.appState().shell.loginStart) next.startHidden = false
    if (this.loginCommand && next.startHidden !== before.startHidden) {
      setAutostart(
        appLoginFile(this.env),
        next.startHidden ? appLoginEntry(this.loginCommand) : null,
      )
    }
    // Before the page hears of it: it asks for the mouse's description again right away.
    if (next.untestedCombos !== before.untestedCombos && this.current.phase === 'ready') {
      await this.client?.request('options', { untestedCombos: next.untestedCombos })
    }
    this.settings.update(next)
    this.touch()
    if (next.accentSync && !before.accentSync) this.syncAccent()
  }

  private readyClient(): BridgeClient {
    if (!this.client || this.current.phase !== 'ready') {
      throw new BackendError({ code: 'NOT_READY', message: 'rivalcfg is not available right now.' })
    }
    return this.client
  }

  /** Tells every page what the core just sent on its own. */
  private announce(device: string, values: SettingValues, profileId: string | null) {
    this.external = { seq: (this.external?.seq ?? 0) + 1, device, values, profileId }
    this.touch()
  }

  /**
   * Sets every light zone to the desktop's accent colour, live and unsaved.
   * `only` limits it to one mouse (the one that just connected).
   */
  private syncAccent(only?: string): Promise<void> {
    this.queue = this.queue.then(async () => {
      const color = this.accentColor
      const client = this.client
      if (!client || !color || !this.settings.value.accentSync) return
      if (this.current.phase !== 'ready') return
      for (const { id } of this.current.devices) {
        if (only && id !== only) continue
        try {
          const values = await retrying(async () => {
            const description = DescriptionSchema.parse(
              await client.request('describe', { device: id }),
            )
            const wanted = accentValues(color, description.settings)
            if (Object.keys(wanted).length === 0) return wanted
            const params = { device: id, values: wanted, save: false }
            this.rememberApplied(params, await client.request('apply', params))
            return wanted
          })
          if (Object.keys(values).length > 0) this.announce(id, values, null)
        } catch {
          // A mouse that cannot be reached now gets the colour when it next connects.
        }
      }
    })
    return this.queue
  }

  /** Sends a whole stored profile, unsaved: what picking a profile in the tray does. */
  private async applyProfile(device: string, id: string): Promise<ProfilesState> {
    const client = this.readyClient()
    const profile = this.store.entry(device).profiles.find((item) => item.id === id)
    if (!profile) {
      throw new BackendError({ code: 'NOT_FOUND', message: 'That profile no longer exists.' })
    }
    const description = DescriptionSchema.parse(await client.request('describe', { device }))
    const values = profileValues(profile.values, description.settings)
    if (leftClickLost(values, description.settings)) {
      throw new BackendError({
        code: 'NEEDS_CONFIRM',
        message: `“${profile.name}” has no left click on any button.`,
        hint: 'Load it in the RivalStudio window to confirm.',
      })
    }
    const params = { device, values, save: false }
    const result = ApplyResultSchema.parse(await client.request('apply', params))
    this.rememberApplied(params, result)
    const first = result.errors[0]
    if (first && result.applied.length === 0) {
      throw new BackendError({ code: 'APPLY_FAILED', message: first.message })
    }
    this.store.activate(device, id)
    const sent: SettingValues = {}
    for (const name of result.applied) {
      const value = values[name]
      if (value !== undefined) sent[name] = value
    }
    this.announce(device, sent, id)
    // With colour sync on, the accent colour replaces the profile's zone colours.
    void this.syncAccent(device)
    return this.profilesState(device)
  }

  /** Resolves once rivalcfg answers, or after `timeout` ms if it does not. */
  private whenReady(timeout: number): Promise<void> {
    if (this.current.phase !== 'starting') return Promise.resolve()
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        stop()
        resolve()
      }
      const stop = this.subscribe((state) => {
        if (state.phase !== 'starting') done()
      })
      const timer = setTimeout(done, timeout)
    })
  }

  /** Next, previous or named profile on every connected mouse: what the command line asks for. */
  private async stepProfiles(step: ProfileStep): Promise<ProfileStepResult> {
    // The command may be what started the app: give the bridge a moment to come up.
    await this.whenReady(8000)
    const result: ProfileStepResult = { switched: [], problems: [] }
    if (this.current.phase !== 'ready') {
      result.problems.push('rivalcfg is not available right now.')
      return result
    }
    const wanted = step.name?.trim().toLowerCase()
    if (!wanted && !step.direction) {
      throw new BackendError({ code: 'INVALID_PARAMS', message: 'Say which profile to switch to.' })
    }
    const devices = this.current.devices.filter(
      (device) => !step.device || device.id === step.device,
    )
    if (devices.length === 0) result.problems.push('No mouse is connected.')
    for (const device of devices) {
      const entry = this.store.entry(device.id)
      const { profiles } = entry
      const index = wanted
        ? profiles.findIndex((profile) => profile.name.toLowerCase() === wanted)
        : nextIndex(
            profiles.findIndex((profile) => profile.id === entry.activeId),
            profiles.length,
            step.direction === 'previous' ? -1 : 1,
          )
      const profile = profiles[index]
      if (!profile) {
        result.problems.push(
          wanted
            ? `${device.name} has no profile named “${step.name?.trim()}”.`
            : `${device.name} has no profiles yet.`,
        )
        continue
      }
      try {
        await this.applyProfile(device.id, profile.id)
        result.switched.push({ device: device.id, mouse: device.name, profile: profile.name })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        result.problems.push(`${device.name}: ${message}`)
      }
    }
    return result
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
        this.touch()
        return this.profilesState(device)
      }
      case 'profileDelete':
        this.store.delete(params.device as string, params.id as string)
        this.touch()
        return this.profilesState(params.device as string)
      case 'profileActivate':
        this.store.activate(params.device as string, params.id as string | null)
        this.touch()
        return this.profilesState(params.device as string)
      case 'profileApply':
        return this.applyProfile(params.device as string, params.id as string)
      case 'profileStep':
        return this.stepProfiles(params as ProfileStep)
      case 'setSettings':
        await this.changeSettings(params as Partial<AppSettings>)
        return null
      case 'setRestore':
        this.store.setRestore(params.device as string, params.enabled as boolean)
        return this.profilesState(params.device as string)
      case 'setAutostart':
        this.writeAutostart(params.enabled as boolean)
        return this.profilesState(params.device as string)
      default: {
        const result = await this.readyClient().request(name, params)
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

  /** Mice that just appeared get their lighting back if they asked, then the accent colour. */
  private noticeDevices(devices: Device[], client: BridgeClient) {
    const now = new Set(devices.map((device) => device.id))
    for (const id of now) {
      if (this.connected.has(id)) continue
      const entry = this.store.entry(id)
      void (async () => {
        if (entry.restoreOnConnect) await this.restore(client, id, entry.last)
        await this.syncAccent(id)
      })()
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
          this.set({ ...this.current, devices })
          this.noticeDevices(devices, client)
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
      await client.request('options', { untestedCombos: this.settings.value.untestedCombos })
      const listed = DevicesSchema.parse(await client.request('devices'))
      if (generation !== this.generation) return
      devices = listed.devices
      // Simulated mice keep their profiles in memory only, unless a file was asked for.
      const file = this.options.profilesFile ?? (hello.dryRun ? null : this.profilesFile)
      if (this.store.file !== file) this.store = new ProfileStore(file)
      this.refreshLoginBridge()
      this.connected = new Set()
      this.set({ phase: 'ready', hello, devices, demo: this.demo })
      this.noticeDevices(devices, client)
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

  private set(state: ServicePhase) {
    this.current = { ...state, app: this.appState(), external: this.external }
    for (const listener of this.listeners) listener(this.current)
  }

  /** Pushes the current state again: settings, profiles or the accent colour changed. */
  private touch() {
    this.set(this.current)
  }
}

/** Runs `task`, trying again while the mouse cannot be opened yet (it may just have been plugged in). */
async function retrying<T>(task: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await task()
    } catch (error) {
      const retry =
        error instanceof BackendError &&
        ['DEVICE_OPEN_FAILED', 'DEVICE_NOT_FOUND', 'DEVICE_IO'].includes(error.code)
      if (!retry || attempt === RESTORE_ATTEMPTS - 1) throw error
      await new Promise((resolve) => setTimeout(resolve, 700))
    }
  }
}

/** The profile after (or before) `current` in a list of `count`, wrapping; -1 when the list is empty. */
export function nextIndex(current: number, count: number, step: 1 | -1): number {
  if (count === 0) return -1
  if (current < 0) return step === 1 ? 0 : count - 1
  return (current + step + count) % count
}

/** Quotes one word of a command for a shell, only where it needs it. */
function shellQuote(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`
}

function firstDeviceId(value: string | undefined) {
  const match = value?.toLowerCase().match(/[0-9a-f]{4}:[0-9a-f]{4}/)
  return match ? match[0] : null
}
