import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { pluginUIBuildGuard } from './src/plugins/build-guard'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@mediatool/plugin-ui': fileURLToPath(new URL('./src/plugins/ui-runtime.ts', import.meta.url)),
    },
    dedupe: ['react', 'react-dom'],
  },
  plugins: [
    react(),
    tailwindcss(),
    pluginUIBuildGuard(),
    {
      name: 'precompressed-hashed-assets',
      writeBundle(options, bundle) {
        for (const name of Object.keys(bundle)) {
          if (/\.(js|css)$/.test(name)) {
            const filePath = resolve(options.dir!, name)
            const raw = readFileSync(filePath)
            if (raw.length >= 1024) {
              writeFileSync(filePath + '.gz', gzipSync(raw, { level: 9 }))
            }
          }
        }
      },
    },
    {
      name: 'safe-pwa-build',
      writeBundle(_options, bundle) {
        const publicFiles = ['sw.js', 'offline.html', 'manifest.webmanifest', 'pwa/icon-192.png', 'pwa/icon-512.png']
        const id = createHash('sha256')
          .update(
            Object.keys(bundle).sort().join('\n') +
              publicFiles.map((name) => readFileSync(fileURLToPath(new URL('./public/' + name, import.meta.url)))).join(''),
          )
          .digest('hex')
          .slice(0, 16)
        const target = fileURLToPath(new URL('../internal/platform/webui/assets/sw.js', import.meta.url))
        writeFileSync(
          target,
          readFileSync(fileURLToPath(new URL('./public/sw.js', import.meta.url)), 'utf8').replaceAll('__BUILD_ID__', id),
        )
      },
    },
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: false },
      '/readyz': 'http://127.0.0.1:8080',
    },
  },
  build: {
    outDir: fileURLToPath(new URL('../internal/platform/webui/assets', import.meta.url)),
    emptyOutDir: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'react-vendor'
          }
          if (id.includes('node_modules/@tanstack/')) {
            return 'tanstack-vendor'
          }
          if (
            id.includes('node_modules/@radix-ui/') ||
            id.includes('node_modules/lucide-react/') ||
            id.includes('node_modules/cmdk/') ||
            id.includes('node_modules/sonner/')
          ) {
            return 'ui-vendor'
          }
        },
      },
    },
  },
})
