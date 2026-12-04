import { copyFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, normalizePath } from 'vite'

const privateCode = ['server/', 'netlify/'].map(dir => normalizePath(fileURLToPath(new URL(dir, import.meta.url))))

export default defineConfig({
  plugins: [{
    // The globe and replay pages are client-routed. Emitting the app shell at their folders makes /globe and /replay/?id=... work
    // on any static host. Netlify redirects (public/_redirects) add the canonical /replay/<id> form.
    name: 'spa-shells',
    closeBundle() {
      const dist = fileURLToPath(new URL('dist/', import.meta.url))
      for (const folder of ['globe', 'replay']) { mkdirSync(dist + folder, { recursive: true }); copyFileSync(dist + 'index.html', dist + folder + '/index.html') }
    },
  }, {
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
