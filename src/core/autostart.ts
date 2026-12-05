/**
 * A login entry that re-sends lighting without starting the app: it runs the
 * bridge's `restore` command once. Linux only (XDG autostart) for now.
 */
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export function autostartFile(env: NodeJS.ProcessEnv, home = homedir()) {
  return join(
    env.XDG_CONFIG_HOME || join(home, '.config'),
    'autostart',
    'rivalstudio-restore.desktop',
  )
}

/** Quotes one argument for the Exec key of a desktop entry. */
export function desktopQuote(argument: string) {
  return `"${argument.replace(/(["`$\\])/g, '\\$1').replaceAll('%', '%%')}"`
}

export function desktopEntry(python: readonly string[], bridgePath: string, profilesFile: string) {
  const exec = [...python, bridgePath, 'restore', '--file', profilesFile]
    .map(desktopQuote)
    .join(' ')
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=RivalStudio: restore mouse lighting',
    'Comment=Re-sends the colours RivalStudio last set, once at login',
    `Exec=${exec}`,
    'NoDisplay=true',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n')
}

export function isAutostartEnabled(file: string) {
  return existsSync(file)
}

export function setAutostart(file: string, content: string | null) {
  if (content === null) {
    rmSync(file, { force: true })
    return
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, { mode: 0o644 })
}

/**
 * Where the login entry's own copy of the bridge lives. A packaged app's files
 * can sit at a path that changes on every start (an AppImage mounts itself
 * somewhere new each time), so the entry must not point into the app.
 */
export function loginBridgeFile(env: NodeJS.ProcessEnv, home = homedir()) {
  return join(
    env.XDG_DATA_HOME || join(home, '.local', 'share'),
    'rivalstudio',
    'rivalstudio_bridge.py',
  )
}

/** Copies the bridge to its stable place and returns that path. */
export function installLoginBridge(source: string, target: string) {
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(source, target)
  return target
}

/** The login entry that starts the app itself, hidden in the tray. */
export function appLoginFile(env: NodeJS.ProcessEnv, home = homedir()) {
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'autostart', 'rivalstudio.desktop')
}

export function appLoginEntry(command: readonly string[]) {
  const exec = [...command, '--hidden'].map(desktopQuote).join(' ')
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=RivalStudio',
    'Comment=Starts RivalStudio in the tray',
    `Exec=${exec}`,
    'Icon=rivalstudio',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n')
}
