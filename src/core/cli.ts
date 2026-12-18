/**
 * The profile commands: `--next-profile`, `--previous-profile`, `--profile=<name>`,
 * and a bare `--profile`, which prints the active one.
 */
import { readFileSync } from 'node:fs'
import type { ProfileStep } from '../shared/protocol'

/**
 * Reads a profile command out of a command line, or `null` when there is none.
 * A second start hands its arguments to the running app, which may reorder
 * them, so `--profile=<name>` is the form to rely on; `--profile <name>` is
 * accepted when the name follows directly.
 */
export function profileCommand(argv: readonly string[]): ProfileStep | null {
  for (const [index, arg] of argv.entries()) {
    if (arg === '--next-profile') return { direction: 'next' }
    if (arg === '--previous-profile') return { direction: 'previous' }
    if (arg.startsWith('--profile=')) {
      const name = arg.slice('--profile='.length).trim()
      if (name) return { name }
    }
    if (arg === '--profile') {
      const name = argv[index + 1]?.trim()
      if (name && !name.startsWith('--')) return { name }
    }
  }
  return null
}

/** Whether the command line is a bare `--profile`: a question, not a switch. */
export function asksCurrentProfile(argv: readonly string[]): boolean {
  if (profileCommand(argv)) return false
  return argv.some((arg, index) => {
    if (arg !== '--profile') return false
    const next = argv[index + 1]
    return next === undefined || next.startsWith('--')
  })
}

/**
 * The lines a bare `--profile` prints, read straight from the profiles file so
 * that it answers whether or not the app is running. One mouse: its active
 * profile's name. Several: `<mouse id><TAB><name>` each. None active: nothing.
 */
export function currentProfileLines(file: string): string[] {
  let devices: unknown
  try {
    devices = JSON.parse(readFileSync(file, 'utf8'))?.devices
  } catch {
    return []
  }
  if (!devices || typeof devices !== 'object') return []
  const active: [string, string][] = []
  for (const [id, entry] of Object.entries(devices as Record<string, unknown>)) {
    const { activeId, profiles } = (entry ?? {}) as { activeId?: unknown; profiles?: unknown }
    if (typeof activeId !== 'string' || !Array.isArray(profiles)) continue
    const name = profiles.find((profile) => profile?.id === activeId)?.name
    if (typeof name === 'string') active.push([id, name])
  }
  const [only] = active
  if (active.length === 1 && only) return [only[1]]
  return active.map(([id, name]) => `${id}\t${name}`)
}
