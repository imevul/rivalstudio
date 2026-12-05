/** The app's own preferences, in one small JSON file next to the profiles. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { type AppSettings, AppSettingsSchema } from '../shared/protocol'

export class SettingsStore {
  private current: AppSettings = AppSettingsSchema.parse({})

  /** `file` is `null` for settings that last only as long as the app runs. */
  constructor(readonly file: string | null) {
    if (!file || !existsSync(file)) return
    try {
      this.current = AppSettingsSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
    } catch {
      // Unreadable settings fall back to the defaults; the file is replaced on the next change.
    }
  }

  get value(): AppSettings {
    return this.current
  }

  update(change: Partial<AppSettings>): AppSettings {
    this.current = AppSettingsSchema.parse({ ...this.current, ...change })
    if (this.file) {
      mkdirSync(dirname(this.file), { recursive: true })
      const temporary = `${this.file}.tmp`
      writeFileSync(temporary, `${JSON.stringify(this.current, null, 2)}\n`, { mode: 0o600 })
      renameSync(temporary, this.file)
    }
    return this.current
  }
}
