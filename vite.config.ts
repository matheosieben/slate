import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { slatePlugin } from './server/slatePlugin.ts'

// User data written at runtime must not trigger reloads. `inspiration/` is anchored to the project
// root because `src/inspiration/` is source code.
const inspirationData = fileURLToPath(new URL('./inspiration/', import.meta.url)) + '**'
// Absolute repo path, so agent prompts built in the browser can name local asset files.
const slateRoot = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '')
const userData = ['**/boards/**', '**/assets/**', '**/brands/**', '**/exports/**', '**/.screenshots/**', inspirationData]

export default defineConfig({
  plugins: [react(), slatePlugin()],
  define: { __SLATE_ROOT__: JSON.stringify(slateRoot) },
  server: {
    host: '127.0.0.1',
    port: 7400,
    strictPort: true,
    watch: {
      ignored: userData,
      exclude: userData,
    },
  },
})
