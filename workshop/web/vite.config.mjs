import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const api = 'http://127.0.0.1:4107'
const local = {
  host: '127.0.0.1',
  port: 4174,
  strictPort: true,
  proxy: { '/api/v1/': { target: api, changeOrigin: false }, '/covers/': api }
}

export default defineConfig({
  base: '/workshop/',
  // Keep fonts external so the workshop can use a self-only font policy.
  build: { assetsInlineLimit: 0 },
  plugins: [vue()],
  resolve: { dedupe: ['vue', '@lucide/vue'] },
  server: {
    ...local,
    // Each app provides its own Vue runtime for the shared catalog.
    fs: {
      allow: [
        '.',
        '../shared',
        '../../wallitor-gui/src/assets/logo.svg',
        '../../wallitor-gui/src/i18n/permissions.ts',
        '../../skills/wallitor/schema.json'
      ]
    }
  },
  preview: local
})
