import { spawnSync } from 'node:child_process'

const { error, status } = spawnSync(
  'cargo',
  ['test', '--locked', '--manifest-path', 'src-tauri/Cargo.toml', '--lib', 'wallpaper_api::'],
  { stdio: 'inherit', env: { ...process.env, WALLITOR_GENERATE_PREVIEW: '1' } }
)
if (error) throw error
process.exitCode = status ?? 1
