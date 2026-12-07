import { defineConfig, Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'
import path from 'path'

const PROD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: media:; media-src 'self' media: blob:; connect-src 'self' media:; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none';"

function productionCspPlugin(): Plugin {
  return {
    name: 'sidplayer-prod-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<title>SidPlayer</title>',
        `<meta http-equiv="Content-Security-Policy" content="${PROD_CSP}" />\n    <title>SidPlayer</title>`
      )
    }
  }
}

export default defineConfig({
  plugins: [
    react(),
    productionCspPlugin(),
    electron([
      {
        entry: 'src/main/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron/main',
            rollupOptions: {
              external: ['electron']
            }
          }
        }
      },
      {
        entry: 'src/preload/index.ts',
        onstart(options) {
          options.reload()
        },
        vite: {
          build: {
            outDir: 'dist-electron/preload',
            lib: {
              entry: 'src/preload/index.ts',
              formats: ['cjs'],
              fileName: () => '[name].cjs'
            },
            rollupOptions: {
              external: ['electron']
            }
          }
        }
      }
    ])
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src/renderer'),
      '@shared': path.resolve(import.meta.dirname, 'src/shared')
    }
  },
  server: {
    port: 5173
  }
})
