import { fileURLToPath } from 'node:url'
import { defineConfig, normalizePath } from 'vite'

const privateCode = ['server/', 'netlify/'].map(dir => normalizePath(fileURLToPath(new URL(dir, import.meta.url))))

export default defineConfig({
  plugins: [{
    name: 'server-only-code',
    load(id) {
      if (privateCode.some(path => normalizePath(id).startsWith(path))) {
        this.error('The browser application cannot import server-only code.')
      }
    },
  }],
  server: { watch: { ignored: ['**/.local/**', '**/test-results/**', '**/playwright-report/**'] } },
  build: { rollupOptions: { output: { manualChunks(id) {
    if (id.includes('/node_modules/three/')) return 'three'
  } } } },
})
