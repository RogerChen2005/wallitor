import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { examples } from './catalog.js'

const root = join(import.meta.dirname, '..')
const bytesOf = (path) => readFileSync(join(root, path))
const read = (path) => bytesOf(path).toString('utf8')
const schemaPath = '../skills/wallitor/schema.json'
const previewPolicy =
  "default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'"

// Only the seven reviewed samples in the repository. Community files must
// never go through this build pipeline or execute on the documentation site.
export function generateAssets(out) {
  const schema = JSON.parse(read(schemaPath))
  function file(dest, body) {
    const path = join(out, dest)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, body)
  }
  const copy = (source, dest) => file(dest, bytesOf(source))
  const downloads = {}
  function download(source, name) {
    const bytes = bytesOf(source)
    // Serve source as text. Proxies may inject scripts into text/html, and
    // servers commonly interpret .d.ts as a video transport stream.
    file('downloads/' + name + '.txt', bytes)
    downloads[name] = bytes.toString('utf8')
  }
  copy('src/assets/scenes.js', 'assets/scenes.js')
  copy('src/assets/search.js', 'assets/search.js')
  copy('../wallitor-gui/src/assets/logo.svg', 'assets/logo.svg')
  copy(
    'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
    'assets/manrope.woff2'
  )
  copy('node_modules/minisearch/dist/umd/index.js', 'assets/minisearch.js')
  download('../skills/wallitor/wallitor.d.ts', 'wallitor.d.ts')
  download(schemaPath, 'schema.json')
  download('../skills/wallitor/templates/clock.html', 'clock.html')
  file(
    'licenses.txt',
    [
      '../LICENSE',
      '../LICENSE-lucide.txt',
      'node_modules/astro/LICENSE',
      'node_modules/@astrojs/starlight/LICENSE',
      'node_modules/minisearch/LICENSE.txt',
      'node_modules/@fontsource-variable/manrope/LICENSE'
    ]
      .map(read)
      .join('\n\n') + '\n\nGitHub mark · Simple Icons (CC0-1.0)\n'
  )
  const frame = read('../wallitor-gui/video/frame.js')
  const channels = schema.channels.map(({ key, periodMs }) => key + ':' + periodMs).join(',')
  const samples = read('../wallitor-gui/video/demoSnapshots.json')
  // No fetch calls are required, even when opened from a file: URL.
  file('assets/sample-data.js', 'window.wallitorDemo = ' + samples.trim() + ';\n')
  const prelude = `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${previewPolicy}">
<script data-fps="24" data-channels="${channels}">${frame}</script>
`
  file('assets/prelude.js', 'window.wallitorPrelude = ' + JSON.stringify(prelude) + ';\n')
  for (const [id] of examples) {
    download('../examples/' + id + '.html', id + '.html')
    copy('../wallitor-gui/src/assets/examples/' + id + '.jpg', 'covers/' + id + '.jpg')
  }
  file('assets/sources.js', 'window.wallitorSources = ' + JSON.stringify(downloads) + ';\n')
}
