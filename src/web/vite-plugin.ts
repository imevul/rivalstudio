import type { Server } from 'node:http'
import type { Plugin } from 'vite'
import { RivalService } from '../core/service'
import { attachSocket, createToken } from './server'

/** Runs the core inside the Vite dev server so the UI works in a plain browser. */
export function rivalStudioDevBackend(options: { bridgePath: string }): Plugin {
  const token = createToken()
  return {
    name: 'rivalstudio-dev-backend',
    apply: 'serve',
    configureServer(server) {
      if (!server.httpServer) return
      const service = new RivalService({ bridgePath: options.bridgePath })
      void service.start()
      const detach = attachSocket(server.httpServer as Server, service, token)
      server.httpServer.once('close', () => {
        detach()
        service.stop()
      })
    },
    transformIndexHtml() {
      // Only a page served by this server can read the token: other origins
      // cannot read our HTML, and the socket rejects other origins anyway.
      return [
        { tag: 'meta', attrs: { name: 'rivalstudio-token', content: token }, injectTo: 'head' },
      ]
    },
  }
}
