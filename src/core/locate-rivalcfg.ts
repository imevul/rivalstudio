/**
 * Finds the Python interpreter that can `import rivalcfg`.
 *
 * A desktop app started from a launcher does not inherit the shell's PATH, and
 * rivalcfg may live in a pipx or virtualenv interpreter rather than the system
 * one. The most reliable pointer is the `rivalcfg` executable itself: its first
 * line names the interpreter it was installed for.
 */
import { execFile } from 'node:child_process'
import { access, constants, open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Attempt } from '../shared/protocol'

export interface Candidate {
  /** Executable plus leading arguments, e.g. `['py', '-3']`. */
  command: string[]
  /** Where the candidate came from, for the diagnostics screen. */
  source: string
}

export interface LocateResult {
  found: Candidate | null
  attempts: Attempt[]
  /** Path of a rivalcfg executable that is not a Python script (standalone build). */
  standalone: string | null
}

export interface LocateOptions {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
  /** Returns `null` when the interpreter works, or a short reason when it does not. */
  probe: (candidate: Candidate) => Promise<string | null>
}

const isWindows = (platform: NodeJS.Platform) => platform === 'win32'

/** Directories worth searching even when PATH does not mention them. */
export function searchDirs(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string) {
  const fromPath = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)
  const extra = isWindows(platform)
    ? [join(home, '.local', 'bin'), join(home, 'AppData', 'Roaming', 'Python', 'Scripts')]
    : [
        join(home, '.local', 'bin'),
        '/usr/local/bin',
        '/usr/bin',
        '/bin',
        '/opt/homebrew/bin',
        '/opt/local/bin',
      ]
  return [...new Set([...fromPath, ...extra])]
}

async function isFile(path: string) {
  try {
    await access(path, constants.R_OK)
    return true
  } catch {
    return false
  }
}

async function findExecutable(name: string, dirs: string[], platform: NodeJS.Platform) {
  const names = isWindows(platform) ? [`${name}.exe`, `${name}.cmd`, name] : [name]
  for (const dir of dirs) {
    for (const candidate of names) {
      const path = join(dir, candidate)
      if (await isFile(path)) return path
    }
  }
  return null
}

/** The interpreter named on a script's `#!` line, or `null` when it has none. */
export function parseShebang(firstLine: string): string[] | null {
  if (!firstLine.startsWith('#!')) return null
  const parts = firstLine.slice(2).trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return null
  // `#!/usr/bin/env python3` and `#!/usr/bin/env -S python3 -u`
  if (parts[0]?.endsWith('/env')) {
    const rest = parts.slice(1).filter((part) => part !== '-S')
    return rest.length > 0 ? rest : null
  }
  return parts
}

async function readFirstLine(path: string) {
  const handle = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(512), 0, 512, 0)
    const head = buffer.subarray(0, bytesRead)
    // A NUL byte this early means a binary, not a script.
    if (head.includes(0)) return null
    return head.toString('utf8').split(/\r?\n/, 1)[0] ?? ''
  } finally {
    await handle.close()
  }
}

export async function listCandidates(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  home: string,
): Promise<{ candidates: Candidate[]; standalone: string | null }> {
  const candidates: Candidate[] = []
  let standalone: string | null = null
  const dirs = searchDirs(env, platform, home)

  if (env.RIVALSTUDIO_PYTHON) {
    candidates.push({ command: [env.RIVALSTUDIO_PYTHON], source: 'RIVALSTUDIO_PYTHON' })
  }

  const executable = await findExecutable('rivalcfg', dirs, platform)
  if (executable) {
    const firstLine = await readFirstLine(executable).catch(() => null)
    const interpreter = firstLine === null ? null : parseShebang(firstLine)
    if (interpreter) {
      candidates.push({ command: interpreter, source: `interpreter of ${executable}` })
    } else if (firstLine === null) {
      standalone = executable
    }
  }

  const venvs = isWindows(platform)
    ? [join(home, 'pipx', 'venvs', 'rivalcfg', 'Scripts', 'python.exe')]
    : [
        join(home, '.local', 'share', 'pipx', 'venvs', 'rivalcfg', 'bin', 'python'),
        join(home, '.local', 'pipx', 'venvs', 'rivalcfg', 'bin', 'python'),
      ]
  for (const path of venvs) {
    if (await isFile(path)) candidates.push({ command: [path], source: 'pipx environment' })
  }

  for (const name of ['python3', 'python']) {
    const path = await findExecutable(name, dirs, platform)
    if (path) candidates.push({ command: [path], source: `${name} on this system` })
  }
  if (isWindows(platform)) candidates.push({ command: ['py', '-3'], source: 'Python launcher' })

  const seen = new Set<string>()
  return {
    candidates: candidates.filter((candidate) => {
      const key = candidate.command.join('\u0000')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }),
    standalone,
  }
}

export async function locateRivalcfg(options: LocateOptions): Promise<LocateResult> {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const home = options.home ?? homedir()
  const { candidates, standalone } = await listCandidates(env, platform, home)

  const attempts: Attempt[] = []
  for (const candidate of candidates) {
    const problem = await options.probe(candidate)
    attempts.push({
      python: candidate.command.join(' '),
      source: candidate.source,
      outcome: problem ?? 'ok',
    })
    if (problem === null) return { found: candidate, attempts, standalone }
  }
  return { found: null, attempts, standalone }
}

/** Probes an interpreter by asking the bridge who it is. */
export function bridgeProbe(bridgePath: string, env: NodeJS.ProcessEnv) {
  return (candidate: Candidate) =>
    new Promise<string | null>((resolve) => {
      const [command, ...args] = candidate.command
      if (!command) return resolve('empty command')
      execFile(
        command,
        [...args, bridgePath, 'call', 'hello'],
        { env, timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
        (error, stdout) => {
          try {
            const reply = JSON.parse(stdout) as { ok?: boolean; error?: { message?: string } }
            if (reply.ok) return resolve(null)
            return resolve(reply.error?.message ?? 'the bridge reported an error')
          } catch {
            if (error && 'code' in error && error.code === 'ENOENT') return resolve('not found')
            return resolve(error ? firstLine(error.message) : 'unexpected output')
          }
        },
      )
    })
}

function firstLine(text: string) {
  return text.split('\n', 1)[0]?.slice(0, 200) ?? ''
}
