import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { version } from './package.json'
import { rivalStudioDevBackend } from './src/web/vite-plugin'

const root = dirname(fileURLToPath(import.meta.url))

/**
 * The renderer in a plain browser, talking to the same core over a loopback
 * WebSocket. Used for development and UI tests; `npx rivalstudio` grows out of it.
 */
export default defineConfig({
  root: join(root, 'src/renderer'),
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    tailwindcss(),
    rivalStudioDevBackend({ bridgePath: join(root, 'bridge/rivalstudio_bridge.py') }),
  ],
  server: { host: '127.0.0.1', port: 5183, strictPort: false },
  build: { outDir: join(root, 'dist/web'), emptyOutDir: true },
})
