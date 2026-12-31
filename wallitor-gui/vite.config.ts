import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

export default defineConfig({
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: [path('.'), path('../workshop/shared'), path('../skills/wallitor')] }
  },
  plugins: [vue()],
  resolve: { alias: { '@': path('./src') }, dedupe: ['vue', '@lucide/vue'] },
  build: {
    target: 'chrome105',
    sourcemap: !!process.env.TAURI_DEBUG,
    rolldownOptions: {
      input: { main: path('./index.html'), video: path('./video/index.html') }
    }
  }
})
