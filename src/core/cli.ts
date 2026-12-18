/** The profile-switching commands: `--next-profile`, `--previous-profile`, `--profile=<name>`. */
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
