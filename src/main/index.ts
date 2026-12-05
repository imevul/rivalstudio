import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, ipcMain, session, shell } from 'electron'
import { RivalService } from '../core/service'
import { toRemoteError } from '../shared/protocol'

const here = dirname(fileURLToPath(import.meta.url))
const devUrl = process.env.ELECTRON_RENDERER_URL
const bridgePath = app.isPackaged
  ? join(process.resourcesPath, 'bridge', 'rivalstudio_bridge.py')
  : join(app.getAppPath(), 'bridge', 'rivalstudio_bridge.py')

const service = new RivalService({ bridgePath })
let window: BrowserWindow | null = null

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

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.focus()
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
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    service.stop()
    app.quit()
  })
}
