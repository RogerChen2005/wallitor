import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

// Bundle the production HTML surface separately for the optional headless
// preview. The installation needs neither Node nor a development server.
export default defineConfig({
  publicDir: false,
  resolve: { alias: { '@': path('../src') } },
  build: {
    target: 'chrome105',
    outDir: 'dist-preview',
    lib: {
      entry: path('../video/agentPreview.ts'),
      name: 'WallitorPreview',
      formats: ['iife'],
      fileName: () => 'preview.js'
    }
  }
})
