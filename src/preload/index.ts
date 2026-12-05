/**
 * The only bridge between the page and the main process. Runs sandboxed, so it
 * may import nothing but `electron`; the operation list is enforced in main.
 */
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('rivalstudio', {
  invoke: (name: string, params: unknown) => ipcRenderer.invoke('rivalstudio:invoke', name, params),
  subscribe: (listener: (state: unknown) => void) => {
    const handler = (_event: unknown, state: unknown) => listener(state)
    ipcRenderer.on('rivalstudio:state', handler)
    return () => {
      ipcRenderer.removeListener('rivalstudio:state', handler)
    }
  },
})
