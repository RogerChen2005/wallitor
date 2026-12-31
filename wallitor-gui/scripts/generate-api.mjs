import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

// A downloaded single-file wallpaper must work without relative imports.
const helper = readFileSync('../skills/wallitor/viewport.js', 'utf8').trimEnd()
for (const name of ['aurora', 'autumn-canal', 'bloom', 'fishing-village', 'gargantua']) {
  const path = '../examples/' + name + '.html'
  const html = readFileSync(path, 'utf8')
  const block = /\/\/ BEGIN viewport\.js[\s\S]*?\/\/ END viewport\.js/
  if (!block.test(html)) throw new Error('Missing viewport helper in ' + path)
  const water = ['aurora', 'autumn-canal'].includes(name)
    ? '\n' + readFileSync('scripts/reflected-scene.js', 'utf8').trimEnd() : ''
  const updated = html.replace(block, () => '// BEGIN viewport.js\n' + helper + water + '\n// END viewport.js')
  if (html !== updated) writeFileSync(path, updated)
}

const { error, status } = spawnSync(
  'cargo',
  ['test', '--locked', '--manifest-path', 'src-tauri/Cargo.toml', '--lib', 'wallpaper_api::'],
  { stdio: 'inherit', env: { ...process.env, WALLITOR_GENERATE_PREVIEW: '1' } }
)
if (error) throw error
process.exitCode = status ?? 1
