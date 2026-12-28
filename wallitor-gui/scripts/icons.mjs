import { copyFile, mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import tauri from '@tauri-apps/cli'

// Generate just the desktop assets Wallitor ships from the same SVG as the UI.
const scratch = 'node_modules/.cache/wallitor-icons'
await mkdir(scratch, { recursive: true })
await tauri.run(['icon', 'src/assets/logo.svg', '--output', scratch])
for (const file of await readdir(scratch, { withFileTypes: true })) {
  if (file.isFile() && /\.(png|ico|icns)$/.test(file.name)) {
    await copyFile(join(scratch, file.name), join('src-tauri/icons', file.name))
  }
}
await copyFile(join(scratch, 'icon.ico'), 'public/favicon.ico')
