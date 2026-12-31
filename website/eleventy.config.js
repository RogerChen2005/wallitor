import { hash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import * as lucide from '@lucide/vue'
import { languages, examples, pages } from './lib/catalog.js'
import { generate } from './lib/documents.js'

const read = (path) => readFileSync(path, 'utf8')
const schemaPath = '../skills/wallitor/schema.json'
const previewPolicy =
  "default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'"

// Only the seven reviewed samples in the repository. Community files must
// never go through this build pipeline or execute on the documentation site.
function assets(out, documents, schema) {
  function file(dest, body) {
    const path = join(out, dest)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, body)
  }
  const copy = (source, dest) => file(dest, readFileSync(source))
  const downloads = {}
  function download(source, name) {
    const bytes = readFileSync(source)
    // Serve source as text. Proxies may inject scripts into text/html, and
    // servers commonly interpret .d.ts as a video transport stream.
    file('downloads/' + name + '.txt', bytes)
    downloads[name] = bytes.toString('utf8')
  }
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
  for (const lang of languages) {
    const index = documents.filter((d) => d.lang === lang).flatMap((d) => d.search)
    file('assets/search-' + lang + '.js', 'window.wallitorIndex = ' + JSON.stringify(index) + ';\n')
  }
}

async function icons() {
  const names = new Set([
    ...pages.map((p) => p[1]),
    ...'search menu x sun moon check languages chevron-down chevron-right arrow-up-right arrow-right arrow-left download play pause book-open code-xml list'.split(
      ' '
    )
  ])
  const svg = {}
  for (const name of names) {
    const key = name.replace(/(^|-)([a-z])/g, (_, dash, c) => c.toUpperCase())
    if (!lucide[key]) throw Error('Unknown Lucide icon ' + key)
    svg[name] = await renderToString(h(lucide[key], { strokeWidth: 1.8 }))
  }
  svg.github = read('../wallitor-gui/src/assets/github.svg').replace(
    '<svg role="img"',
    '<svg aria-hidden="true" class="github" fill="currentColor"'
  )
  return svg
}

export default async function (config) {
  const symbols = await icons()
  config.addFilter('versioned', (file) => {
    const version = hash('sha256', readFileSync(join('src/assets', file))).slice(0, 12)
    return 'assets/' + file + '?v=' + version
  })
  config.addFilter('icon', (name) => {
    if (!symbols[name]) throw Error('Missing icon ' + name)
    return symbols[name]
  })
  config.addPassthroughCopy('src/assets')
  for (const path of [
    'content',
    '../docs/html-api*.md',
    '../examples',
    '../wallitor-gui/src/assets/examples',
    '../wallitor-gui/video/frame.js',
    '../wallitor-gui/video/demoSnapshots.json',
    '../skills/wallitor/templates/clock.html',
    '../skills/wallitor/wallitor.d.ts',
    schemaPath,
    '../wallitor-gui/package.json'
  ]) {
    config.addWatchTarget(path)
  }
  let documents, schema
  config.on('eleventy.before', () => {
    schema = JSON.parse(read(schemaPath))
    documents = generate()
  })
  config.addGlobalData('documents', () => documents)
  config.addGlobalData('apiSchema', () => schema)
  config.on('eleventy.after', ({ dir }) => assets(dir.output, documents, schema))
  config.setServerOptions({ showAllHosts: false })
  return { dir: { input: 'src', output: 'dist' }, templateFormats: ['njk'] }
}
