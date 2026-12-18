/**
 * The editor's state.
 *
 * A mouse cannot be asked what it is set to, so three copies are kept:
 *   saved    what rivalcfg last wrote to the mouse's memory
 *   applied  what this app last sent (it may not be saved yet)
 *   draft    what the screen shows
 */
import { create } from 'zustand'
import {
  type AppSettings,
  BackendError,
  DEFAULT_APP_STATE,
  type Description,
  type Device,
  type Profile,
  type ProfilesState,
  type ServiceState,
  type Setting,
  type SettingValue,
  type SettingValues,
  type Status,
} from '../../shared/protocol'
import { shellQuote } from '../../shared/shell'
import { backend } from '../backend'
import {
  diff,
  groupByTab,
  isEmpty,
  leftClickLost,
  liveSubset,
  pickLighting,
  profileValues,
  sameValue,
  type TabId,
} from './logic'
import { loadPrefs, savePrefs } from './prefs'

export type Selection = { type: 'button'; id: string } | { type: 'zones'; names: string[] } | null

export interface Notice {
  id: number
  tone: 'ok' | 'error' | 'info'
  text: string
  hint?: string | undefined
}

export type Page = 'device' | 'test' | 'settings' | 'about'

type Busy = 'idle' | 'applying' | 'saving' | 'resetting'

interface State {
  service: ServiceState
  page: Page
  sidebarOpen: boolean
  deviceId: string | null
  loading: boolean
  loadError: string | null
  description: Description | null
  status: Status | null
  profiles: ProfilesState | null
  saved: SettingValues
  applied: SettingValues
  draft: SettingValues
  errors: Record<string, string>
  /** Values the colour sync put on the mouse; they do not count as unsaved edits. */
  synced: SettingValues
  /** The last `external` of the service that was copied into the draft. */
  mirroredSeq: number
  livePreview: boolean
  busy: Busy
  tab: TabId
  selection: Selection
  notice: Notice | null
  /** Set while the app asks before saving a button map with no left click. */
  confirm: 'left-click' | 'reset' | null
}

interface Actions {
  init(): () => void
  setPage(page: Page): void
  toggleSidebar(): void
  selectDevice(id: string | null): Promise<void>
  setValue(name: string, value: SettingValue): void
  setValues(values: SettingValues): void
  runAction(name: string): Promise<void>
  applyNow(): Promise<void>
  save(force?: boolean): Promise<void>
  reapplyAll(): Promise<void>
  revert(): Promise<void>
  resetToFactory(): Promise<void>
  copyCommand(): Promise<void>
  setLivePreview(on: boolean): void
  setTab(tab: TabId): void
  select(selection: Selection): void
  setConfirm(confirm: State['confirm']): void
  setDemo(device: string | null): Promise<void>
  retry(): Promise<void>
  dismissNotice(): void
  loadProfile(id: string): Promise<void>
  saveProfile(name: string, id?: string): Promise<boolean>
  deleteProfile(id: string): Promise<void>
  importProfile(name: string, values: SettingValues): Promise<boolean>
  setRestore(enabled: boolean): Promise<void>
  setAutostart(enabled: boolean): Promise<void>
  setSettings(change: Partial<AppSettings>): Promise<void>
}

const LIVE_DELAY_MS = 90
let liveTimer: ReturnType<typeof setTimeout> | null = null
let liveRunning = false
let liveQueued = false
let noticeId = 0

const blank = {
  loading: false,
  loadError: null,
  description: null,
  status: null,
  profiles: null,
  saved: {},
  applied: {},
  draft: {},
  errors: {},
  synced: {},
  mirroredSeq: 0,
  busy: 'idle' as Busy,
  selection: null,
  confirm: null,
}

export const useStore = create<State & Actions>((set, get) => {
  const notify = (tone: Notice['tone'], text: string, hint?: string) =>
    set({ notice: { id: ++noticeId, tone, text, hint } })

  const fail = (error: unknown, fallback: string) => {
    if (error instanceof BackendError) notify('error', error.message, error.hint)
    else notify('error', fallback)
  }

  const settings = (): Setting[] => get().description?.settings ?? []

  /** Sends values and folds the outcome back into the state. Returns success. */
  const send = async (values: SettingValues, save: boolean): Promise<boolean> => {
    const { deviceId } = get()
    if (!deviceId) return false
    const result = await backend.invoke('apply', { device: deviceId, values, save })
    if (get().deviceId !== deviceId) return false
    const errors = { ...get().errors }
    for (const name of Object.keys(values)) delete errors[name]
    for (const error of result.errors) errors[error.name] = error.message
    const sent: SettingValues = {}
    for (const name of result.applied) {
      const value = values[name]
      if (value !== undefined) sent[name] = value
    }
    set((state) => ({
      errors,
      applied: { ...state.applied, ...sent },
      saved: result.saved ? { ...state.saved, ...state.applied, ...sent } : state.saved,
    }))
    return result.errors.length === 0
  }

  const livePush = async () => {
    if (liveRunning) {
      liveQueued = true
      return
    }
    liveRunning = true
    try {
      do {
        liveQueued = false
        const state = get()
        if (!state.livePreview || state.busy !== 'idle') break
        const pending = liveSubset(diff(state.draft, state.applied), settings())
        if (isEmpty(pending)) break
        await send(pending, false)
      } while (liveQueued)
    } catch (error) {
      fail(error, 'Could not update the mouse.')
    } finally {
      liveRunning = false
    }
  }

  const scheduleLive = () => {
    if (!get().livePreview) return
    if (liveTimer) clearTimeout(liveTimer)
    liveTimer = setTimeout(() => void livePush(), LIVE_DELAY_MS)
  }

  const syncDevices = (service: ServiceState) => {
    const devices: Device[] = service.phase === 'ready' ? service.devices : []
    const current = get().deviceId
    if (current && devices.some((device) => device.id === current)) return
    void get().selectDevice(devices[0]?.id ?? null)
  }

  const prefs = loadPrefs()

  /**
   * Shows what the core sent to this mouse on its own (the accent colour, or a
   * profile picked in the tray) without sending it again.
   */
  const mirrorExternal = (justLoaded: boolean) => {
    const { service, deviceId, description, mirroredSeq } = get()
    const external = service.external
    if (!external || !description || external.device !== deviceId) return
    if (external.seq === mirroredSeq) return
    // A profile sent before this mouse was (re)loaded may be out of date by now;
    // the accent colour is sent again on every connect, so that one always holds.
    if (justLoaded && external.profileId) {
      set({ mirroredSeq: external.seq })
      return
    }
    const values = profileValues(external.values, description.settings)
    set((state) => {
      const synced = { ...state.synced }
      for (const [name, value] of Object.entries(values)) {
        if (external.profileId) delete synced[name]
        else synced[name] = value
      }
      return {
        mirroredSeq: external.seq,
        synced,
        draft: { ...state.draft, ...values },
        applied: { ...state.applied, ...values },
      }
    })
    if (external.profileId) {
      backend
        .invoke('profiles', { device: external.device })
        .then((profiles) => get().deviceId === external.device && set({ profiles }))
        .catch(() => {})
    }
  }

  return {
    service: { phase: 'starting', app: DEFAULT_APP_STATE, external: null },
    page: 'device',
    sidebarOpen: prefs.sidebarOpen,
    deviceId: null,
    livePreview: prefs.livePreview,
    tab: 'buttons',
    notice: null,
    ...blank,

    init() {
      const stop = backend.subscribe((service) => {
        set({ service })
        syncDevices(service)
        mirrorExternal(false)
      })
      backend
        .invoke('state', {})
        .then((service) => {
          set({ service })
          syncDevices(service)
          mirrorExternal(false)
        })
        .catch(() => {})
      return stop
    },

    async selectDevice(id) {
      if (liveTimer) clearTimeout(liveTimer)
      set({ ...blank, deviceId: id, loading: id !== null })
      if (!id) return
      try {
        const [description, profiles] = await Promise.all([
          backend.invoke('describe', { device: id }),
          backend.invoke('profiles', { device: id }).catch(() => null),
        ])
        if (get().deviceId !== id) return
        // With "restore on connect", the mouse was just sent its last lighting again,
        // so that is what it shows, whether or not it was ever saved.
        const restored = profiles?.restoreOnConnect
          ? pickLighting(profiles.last, description.settings)
          : {}
        const values = { ...description.saved.values, ...restored }
        const tabs = [...groupByTab(description.settings).keys()]
        set((state) => ({
          description,
          profiles,
          saved: description.saved.values,
          applied: values,
          draft: values,
          loading: false,
          tab: tabs.includes(state.tab) ? state.tab : (tabs[0] ?? 'advanced'),
        }))
        mirrorExternal(true)
        if (description.capabilities.battery || description.capabilities.firmware) {
          backend
            .invoke('status', { device: id })
            .then((status) => get().deviceId === id && set({ status }))
            .catch(() => {})
        }
      } catch (error) {
        if (get().deviceId !== id) return
        set({
          loading: false,
          loadError:
            error instanceof BackendError
              ? [error.message, error.hint].filter(Boolean).join('\n')
              : 'Could not read this device.',
        })
      }
    },

    setValue(name, value) {
      get().setValues({ [name]: value })
    },

    setValues(values) {
      set((state) => ({ draft: { ...state.draft, ...values } }))
      scheduleLive()
    },

    async runAction(name) {
      const { deviceId } = get()
      if (!deviceId) return
      try {
        const result = await backend.invoke('apply', {
          device: deviceId,
          values: { [name]: true },
          save: false,
        })
        const error = result.errors[0]
        if (error) notify('error', error.message)
        else notify('ok', 'Sent to the mouse.')
      } catch (error) {
        fail(error, 'Could not reach the mouse.')
      }
    },

    async applyNow() {
      const state = get()
      const pending = diff(state.draft, state.applied)
      if (isEmpty(pending) || state.busy !== 'idle') return
      set({ busy: 'applying' })
      try {
        const ok = await send(pending, false)
        if (ok) notify('ok', 'Applied. Not saved to the mouse yet.')
        else notify('error', 'Some settings were not accepted.')
      } catch (error) {
        fail(error, 'Could not update the mouse.')
      } finally {
        set({ busy: 'idle' })
      }
    },

    async save(force = false) {
      const state = get()
      if (state.busy !== 'idle') return
      const pending = { ...diff(state.draft, state.saved), ...diff(state.draft, state.applied) }
      if (isEmpty(pending)) return
      if (!force && leftClickLost(pending, settings())) {
        set({ confirm: 'left-click' })
        return
      }
      set({ busy: 'saving', confirm: null })
      try {
        const ok = await send(pending, true)
        if (ok) notify('ok', 'Saved to the mouse.')
        else notify('error', 'Nothing was saved: some settings were not accepted.')
      } catch (error) {
        fail(error, 'Could not save to the mouse.')
      } finally {
        set({ busy: 'idle' })
      }
    },

    async reapplyAll() {
      const state = get()
      if (state.busy !== 'idle') return
      if (leftClickLost(state.draft, settings())) {
        notify('error', 'This button map has no left click. Fix it before re-applying.')
        return
      }
      set({ busy: 'applying' })
      try {
        const ok = await send(state.draft, false)
        notify(ok ? 'ok' : 'error', ok ? 'Everything was sent again.' : 'Some settings failed.')
      } catch (error) {
        fail(error, 'Could not update the mouse.')
      } finally {
        set({ busy: 'idle' })
      }
    },

    async revert() {
      const state = get()
      if (state.busy !== 'idle') return
      if (liveTimer) clearTimeout(liveTimer)
      const undo = diff(state.saved, state.applied)
      set({ draft: state.saved, errors: {}, busy: 'applying' })
      try {
        if (!isEmpty(undo)) await send(undo, false)
        notify('info', 'Back to what was last saved.')
      } catch (error) {
        fail(error, 'Could not restore the mouse.')
      } finally {
        set({ busy: 'idle' })
      }
    },

    async resetToFactory() {
      const { deviceId, busy } = get()
      if (!deviceId || busy !== 'idle') return
      set({ busy: 'resetting', confirm: null })
      try {
        await backend.invoke('reset', { device: deviceId, save: true })
        await get().selectDevice(deviceId)
        notify('ok', 'The mouse is back to factory settings.')
      } catch (error) {
        fail(error, 'Could not reset the mouse.')
        set({ busy: 'idle' })
      }
    },

    async copyCommand() {
      const state = get()
      if (!state.deviceId) return
      const changed = diff(state.draft, state.saved)
      try {
        const result = await backend.invoke('command', {
          device: state.deviceId,
          values: isEmpty(changed) ? state.draft : changed,
          save: true,
        })
        const error = result.errors[0]
        if (error) {
          notify('error', error.message)
          return
        }
        await navigator.clipboard.writeText(shellQuote(result.argv))
        notify(
          'ok',
          isEmpty(changed)
            ? 'Copied a command for every setting.'
            : 'Copied a command for your unsaved changes.',
        )
      } catch (error) {
        fail(error, 'Could not copy the command.')
      }
    },

    setLivePreview(on) {
      set({ livePreview: on })
      savePrefs({ livePreview: on })
      if (on) scheduleLive()
    },
    setPage: (page) => set({ page }),
    toggleSidebar() {
      const sidebarOpen = !get().sidebarOpen
      set({ sidebarOpen })
      savePrefs({ sidebarOpen })
    },
    setTab: (tab) => set({ tab }),
    select: (selection) => set({ selection }),
    setConfirm: (confirm) => set({ confirm }),

    async setDemo(device) {
      try {
        await backend.invoke('setDemo', { device })
      } catch (error) {
        fail(error, 'Could not switch demo mode.')
      }
    },
    async retry() {
      await backend.invoke('retry', {}).catch(() => {})
    },
    dismissNotice: () => set({ notice: null }),

    async loadProfile(id) {
      const { deviceId, profiles } = get()
      const profile = profiles?.profiles.find((item) => item.id === id)
      if (!deviceId || !profile) return
      get().setValues(profileValues(profile.values, settings()))
      try {
        set({ profiles: await backend.invoke('profileActivate', { device: deviceId, id }) })
        notify('info', `Loaded “${profile.name}”. Save to mouse to keep it there.`)
      } catch (error) {
        fail(error, 'Could not switch profile.')
      }
    },

    async saveProfile(name, id) {
      const { deviceId, draft } = get()
      if (!deviceId) return false
      try {
        const profiles = await backend.invoke('profileSave', {
          device: deviceId,
          name,
          values: profileValues(draft, settings()),
          ...(id ? { id } : {}),
        })
        set({ profiles })
        notify('ok', `Profile “${name.trim()}” saved.`)
        return true
      } catch (error) {
        fail(error, 'Could not save the profile.')
        return false
      }
    },

    async deleteProfile(id) {
      const { deviceId } = get()
      if (!deviceId) return
      try {
        set({ profiles: await backend.invoke('profileDelete', { device: deviceId, id }) })
      } catch (error) {
        fail(error, 'Could not delete the profile.')
      }
    },

    async importProfile(name, values) {
      const { deviceId } = get()
      if (!deviceId) return false
      const usable = profileValues(values, settings())
      if (isEmpty(usable)) {
        notify('error', 'That file has no settings this mouse understands.')
        return false
      }
      try {
        const taken = new Set(get().profiles?.profiles.map((item) => item.name.toLowerCase()))
        let unique = name
        for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${name} (${n})`
        const profiles = await backend.invoke('profileSave', {
          device: deviceId,
          name: unique,
          values: usable,
        })
        set({ profiles })
        get().setValues(usable)
        notify('ok', `Imported “${unique}”.`)
        return true
      } catch (error) {
        fail(error, 'Could not import the profile.')
        return false
      }
    },

    async setRestore(enabled) {
      const { deviceId } = get()
      if (!deviceId) return
      try {
        let profiles = await backend.invoke('setRestore', { device: deviceId, enabled })
        // Restoring at login without restoring on connect would do nothing.
        if (!enabled && profiles.autostart.enabled) {
          profiles = await backend.invoke('setAutostart', { device: deviceId, enabled: false })
        }
        set({ profiles })
      } catch (error) {
        fail(error, 'Could not change that setting.')
      }
    },

    async setSettings(change) {
      try {
        await backend.invoke('setSettings', change)
        // What a button can be set to depends on this one: read the mouse's description again.
        const { deviceId, description } = get()
        if (change.untestedCombos !== undefined && deviceId && description) {
          const fresh = await backend.invoke('describe', { device: deviceId })
          set({ description: { ...description, settings: fresh.settings } })
        }
      } catch (error) {
        fail(error, 'Could not change that setting.')
      }
    },
    async setAutostart(enabled) {
      const { deviceId } = get()
      if (!deviceId) return
      try {
        set({ profiles: await backend.invoke('setAutostart', { device: deviceId, enabled }) })
      } catch (error) {
        fail(error, 'Could not change that setting.')
      }
    },
  }
})

/** Draft differs from what the mouse has stored. */
export const selectUnsaved = (state: State) =>
  Object.keys(diff(state.draft, state.saved)).some(
    (name) => !sameValue(state.draft[name], state.synced[name]),
  )
/** Draft differs from what was last sent. */
export const selectUnapplied = (state: State) => !isEmpty(diff(state.draft, state.applied))

/** The profile the draft currently matches, if it was loaded or saved from here. */
export function activeProfile(state: State): { profile: Profile; modified: boolean } | null {
  const profile = state.profiles?.profiles.find((item) => item.id === state.profiles?.activeId)
  if (!profile) return null
  const settings = state.description?.settings ?? []
  const modified = !isEmpty(diff(profileValues(profile.values, settings), state.draft))
  return { profile, modified }
}
