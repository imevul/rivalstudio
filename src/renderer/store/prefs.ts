/** App preferences kept in this browser profile (not on the mouse). */
export interface Prefs {
  sidebarOpen: boolean
  livePreview: boolean
}

const KEY = 'rivalstudio:prefs'
const DEFAULTS: Prefs = { sidebarOpen: true, livePreview: true }

export function loadPrefs(): Prefs {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (typeof stored !== 'object' || stored === null) return DEFAULTS
    const record = stored as Record<string, unknown>
    return {
      sidebarOpen:
        typeof record.sidebarOpen === 'boolean' ? record.sidebarOpen : DEFAULTS.sidebarOpen,
      livePreview:
        typeof record.livePreview === 'boolean' ? record.livePreview : DEFAULTS.livePreview,
    }
  } catch {
    return DEFAULTS
  }
}

export function savePrefs(change: Partial<Prefs>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadPrefs(), ...change }))
  } catch {
    // Storage may be unavailable; the preference then lasts for this run only.
  }
}
