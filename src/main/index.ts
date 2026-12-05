import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, session, shell, systemPreferences } from 'electron'
import { type AccentSource, kdeAccentSource } from '../core/accent'
import { RivalService } from '../core/service'
import { toRemoteError } from '../shared/protocol'
import { AppTray } from './tray'

const here = dirname(fileURLToPath(import.meta.url))
const devUrl = process.env.ELECTRON_RENDERER_URL
const bridgePath = app.isPackaged
  ? join(process.resourcesPath, 'bridge', 'rivalstudio_bridge.py')
  : join(app.getAppPath(), 'bridge', 'rivalstudio_bridge.py')

const sandboxed = Boolean(process.env.FLATPAK_ID)

/** The desktop's own answer, used when `kdeglobals` has none: `#rrggbb` or `null`. */
function portalAccent(): string | null {
  try {
    const color = systemPreferences.getAccentColor()
    return /^[0-9a-f]{6}/i.test(color) ? `#${color.slice(0, 6).toLowerCase()}` : null
  } catch {
    return null
  }
}

/** KDE's settings file first; the desktop portal when the file has nothing (or is stale). */
function accentSource(): AccentSource {
  const kde = kdeAccentSource(process.env)
  let fromFile = kde.read()
  // Set when the desktop says the colour changed but the file we can see did not.
  let override: string | null = null
  return {
    read: () => override ?? kde.read() ?? portalAccent(),
    watch(onChange) {
      const stopFile = kde.watch(() => {
        fromFile = kde.read()
        override = null
        onChange()
      })
      let timer: ReturnType<typeof setTimeout> | undefined
      const changed = () => {
        clearTimeout(timer)
        // Give the file a moment: outside a sandbox it is the better source.
        timer = setTimeout(() => {
          const now = kde.read()
          if (now !== fromFile) {
            fromFile = now
            override = null
          } else if (sandboxed || now === null) {
            // A sandbox can keep seeing the file as it was when the app started.
            override = portalAccent()
          }
          onChange()
        }, 900)
      }
      systemPreferences.on('accent-color-changed', changed)
      return () => {
        clearTimeout(timer)
        stopFile()
        systemPreferences.off('accent-color-changed', changed)
      }
    },
  }
}

/** What starts this app again at login. A sandbox or a development run has nothing to point at. */
function loginCommand(): string[] | null {
  if (!app.isPackaged || sandboxed) return null
  return [process.env.APPIMAGE || process.execPath]
}

const service = new RivalService({
  bridgePath,
  accentSource: accentSource(),
  shell: { tray: true, loginCommand: loginCommand() },
})
let window: BrowserWindow | null = null
let quitting = false
const inBackground = () => service.state.app.settings.background

function isOwnPage(url: string) {
  if (devUrl) return url.startsWith(devUrl)
  return url.startsWith('file://')
}

function createWindow() {
  window = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 940,
    minHeight: 620,
    show: false,
    backgroundColor: '#0e1014',
    autoHideMenuBar: true,
    title: 'RivalStudio',
    // Shown by window managers that do not look the icon up from the desktop entry.
    ...(app.isPackaged ? { icon: join(process.resourcesPath, 'icon.png') } : {}),
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  window.once('ready-to-show', () => window?.show())
  window.on('close', (event) => {
    // With the tray icon on, closing only hides: restore-on-connect and colour sync keep working.
    if (quitting || !inBackground() || !tray.shown) return
    event.preventDefault()
    window?.hide()
  })
  window.on('closed', () => {
    window = null
  })

  // The page never navigates and never opens windows; links go to the browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (!isOwnPage(url)) event.preventDefault()
  })

  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(here, '../renderer/index.html'))
}

function showWindow() {
  if (!window) {
    createWindow()
    return
  }
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

function quit() {
  quitting = true
  app.quit()
}

const tray = new AppTray({
  service,
  icon: app.isPackaged
    ? join(process.resourcesPath, 'tray.png')
    : join(app.getAppPath(), 'build', 'icons', '32x32.png'),
  showWindow,
  toggleWindow: () => {
    if (window?.isVisible() && !window.isMinimized()) window.hide()
    else showWindow()
  },
  quit,
  onProfileError: (error) => {
    // Most often a button map with no left click: that needs the window to confirm.
    showWindow()
    const { message, hint } = toRemoteError(error)
    const options = {
      type: 'warning' as const,
      title: 'RivalStudio',
      message,
      ...(hint ? { detail: hint } : {}),
    }
    if (window) void dialog.showMessageBox(window, options)
    else void dialog.showMessageBox(options)
  },
})

function syncTray() {
  if (inBackground()) tray.show()
  else {
    tray.hide()
    // Without the icon a hidden window could not be reached again.
    if (window && !window.isVisible()) window.show()
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Starting RivalStudio again brings the window back, also where there is no tray to click.
  app.on('second-instance', () => {
    if (app.isReady()) showWindow()
  })

  ipcMain.handle('rivalstudio:invoke', async (event, name: unknown, params: unknown) => {
    // Errors cross IPC as data so their code and hint survive the trip.
    if (!isOwnPage(event.senderFrame?.url ?? '')) {
      return { ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed.' } }
    }
    try {
      return { ok: true, result: await service.invoke(name, params) }
    } catch (error) {
      return { ok: false, error: toRemoteError(error) }
    }
  })
  service.subscribe((state) => window?.webContents.send('rivalstudio:state', state))

  void app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false),
    )
    if (!devUrl) {
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [
              "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'",
            ],
          },
        })
      })
    }
    void service.start()
    syncTray()
    service.subscribe(syncTray)
    // The login entry starts the app with --hidden: straight into the tray, no window.
    if (!(process.argv.includes('--hidden') && inBackground())) createWindow()
    app.on('activate', showWindow)
  })

  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => {
    tray.hide()
    service.stop()
  })
  app.on('window-all-closed', () => {
    if (!inBackground()) app.quit()
  })
}
