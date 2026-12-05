/**
 * The desktop's accent colour. On KDE it lives in `kdeglobals`: an explicit
 * accent colour if one is set, otherwise the colour scheme's selection colour.
 */
import { existsSync, type FSWatcher, readFileSync, watch } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

export interface AccentSource {
  /** The colour as `#rrggbb`, or `null` when there is none to read. */
  read(): string | null
  /** Calls back when the colour may have changed. Returns a function that stops it. */
  watch(onChange: () => void): () => void
}

function rgbToHex(text: string): string | null {
  const parts = text.split(',').map((part) => Number(part.trim()))
  if (parts.length < 3) return null
  const rgb = parts.slice(0, 3)
  if (rgb.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null
  return `#${rgb.map((part) => part.toString(16).padStart(2, '0')).join('')}`
}

/** Reads the accent colour out of the text of a `kdeglobals` file. */
export function parseKdeAccent(text: string): string | null {
  let section = ''
  let accent: string | null = null
  let selection: string | null = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const header = line.match(/^\[(.+)\]$/)
    if (header) {
      section = header[1] ?? ''
      continue
    }
    const pair = line.match(/^([^=]+?)\s*=\s*(.*)$/)
    if (!pair) continue
    const [, key, value] = pair
    if (section === 'General' && key === 'AccentColor') accent = rgbToHex(value ?? '')
    if (section === 'Colors:Selection' && key === 'BackgroundNormal') {
      selection = rgbToHex(value ?? '')
    }
  }
  return accent ?? selection
}

/** Where `kdeglobals` may be. A sandbox moves XDG_CONFIG_HOME, so the usual place is tried too. */
export function kdeGlobalsFiles(env: NodeJS.ProcessEnv, home = homedir()): string[] {
  const files = [join(home, '.config', 'kdeglobals')]
  if (env.XDG_CONFIG_HOME) files.unshift(join(env.XDG_CONFIG_HOME, 'kdeglobals'))
  return [...new Set(files)]
}

export function kdeAccentSource(env: NodeJS.ProcessEnv, home = homedir()): AccentSource {
  const files = kdeGlobalsFiles(env, home)
  return {
    read() {
      for (const file of files) {
        try {
          const color = parseKdeAccent(readFileSync(file, 'utf8'))
          if (color) return color
        } catch {
          // Not there, or not readable: try the next place.
        }
      }
      return null
    },
    watch(onChange) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const watchers: FSWatcher[] = []
      // KDE replaces the file when it saves, so the folder is watched, not the file.
      for (const file of files) {
        const folder = dirname(file)
        if (!existsSync(folder)) continue
        try {
          const watcher = watch(folder, (_event, name) => {
            if (name && !String(name).startsWith(basename(file))) return
            clearTimeout(timer)
            timer = setTimeout(onChange, 400)
          })
          watcher.on('error', () => {})
          watchers.push(watcher)
        } catch {
          // Without a watcher the colour is still read at start and on connect.
        }
      }
      return () => {
        clearTimeout(timer)
        for (const watcher of watchers) watcher.close()
      }
    },
  }
}
