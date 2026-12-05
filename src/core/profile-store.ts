/**
 * Named profiles per mouse, plus what the app last sent to it (so lighting can
 * be restored when the mouse reconnects). One small JSON file; the bridge's
 * `restore` command reads the same file at login.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { BackendError, type Profile, ProfileSchema, type SettingValues } from '../shared/protocol'

const EntrySchema = z.object({
  profiles: z.array(ProfileSchema).default([]),
  activeId: z.string().nullable().default(null),
  restoreOnConnect: z.boolean().default(false),
  /** Every value the app last sent, saved or not. */
  last: z
    .record(
      z.string(),
      z.custom<SettingValues[string]>(() => true),
    )
    .default({}),
})
type Entry = z.infer<typeof EntrySchema>

const FileSchema = z.object({
  version: z.literal(1),
  devices: z.record(z.string(), EntrySchema),
})

export const MAX_PROFILES = 50

export function configDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home = homedir()) {
  if (platform === 'win32')
    return join(env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'RivalStudio')
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'RivalStudio')
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'rivalstudio')
}

export class ProfileStore {
  private devices: Record<string, Entry> = {}

  /** `file` is `null` for a store that lives in memory only (simulated mice). */
  constructor(readonly file: string | null) {
    if (!file || !existsSync(file)) return
    try {
      this.devices = FileSchema.parse(JSON.parse(readFileSync(file, 'utf8'))).devices
    } catch {
      // Keep the unreadable file for the user instead of overwriting it.
      try {
        renameSync(file, `${file}.unreadable`)
      } catch {}
    }
  }

  entry(device: string): Entry {
    return this.devices[device] ?? EntrySchema.parse({})
  }

  save(device: string, input: { id?: string | undefined; name: string; values: SettingValues }) {
    const name = input.name.trim()
    if (!name)
      throw new BackendError({ code: 'INVALID_PARAMS', message: 'A profile needs a name.' })
    const entry = this.entry(device)
    const clash = entry.profiles.find(
      (profile) => profile.name.toLowerCase() === name.toLowerCase() && profile.id !== input.id,
    )
    if (clash) {
      throw new BackendError({
        code: 'PROFILE_EXISTS',
        message: `There is already a profile called “${clash.name}”.`,
      })
    }
    const existing = entry.profiles.find((profile) => profile.id === input.id)
    if (!existing && entry.profiles.length >= MAX_PROFILES) {
      throw new BackendError({
        code: 'TOO_MANY',
        message: `At most ${MAX_PROFILES} profiles per mouse.`,
      })
    }
    const profile: Profile = {
      id: existing?.id ?? randomUUID(),
      name,
      values: input.values,
      updatedAt: new Date().toISOString(),
    }
    const profiles = existing
      ? entry.profiles.map((item) => (item.id === profile.id ? profile : item))
      : [...entry.profiles, profile]
    this.write(device, { ...entry, profiles, activeId: profile.id })
    return profile
  }

  delete(device: string, id: string) {
    const entry = this.entry(device)
    this.write(device, {
      ...entry,
      profiles: entry.profiles.filter((profile) => profile.id !== id),
      activeId: entry.activeId === id ? null : entry.activeId,
    })
  }

  activate(device: string, id: string | null) {
    const entry = this.entry(device)
    if (id !== null && !entry.profiles.some((profile) => profile.id === id)) {
      throw new BackendError({ code: 'NOT_FOUND', message: 'That profile no longer exists.' })
    }
    this.write(device, { ...entry, activeId: id })
  }

  setRestore(device: string, enabled: boolean) {
    this.write(device, { ...this.entry(device), restoreOnConnect: enabled })
  }

  /** Records values that reached the mouse. */
  remember(device: string, values: SettingValues) {
    if (Object.keys(values).length === 0) return
    const entry = this.entry(device)
    this.write(device, { ...entry, last: { ...entry.last, ...values } })
  }

  /** Forgets what was sent (after a factory reset). */
  forget(device: string) {
    this.write(device, { ...this.entry(device), last: {} })
  }

  private write(device: string, entry: Entry) {
    this.devices = { ...this.devices, [device]: entry }
    if (!this.file) return
    mkdirSync(dirname(this.file), { recursive: true })
    const temporary = `${this.file}.tmp`
    writeFileSync(
      temporary,
      `${JSON.stringify({ version: 1, devices: this.devices }, null, 2)}\n`,
      {
        mode: 0o600,
      },
    )
    renameSync(temporary, this.file)
  }
}
