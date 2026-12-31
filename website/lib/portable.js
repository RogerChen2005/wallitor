import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { hash } from 'node:crypto'
import { join, posix, sep } from 'node:path'
import { defaultTreeAdapter as tree, parse, serialize } from 'parse5'
import { build } from 'rolldown'

function* elements(root) {
  // Snapshot each sibling list before detaching redundant preload links.
  for (const node of root.childNodes.slice()) {
    if (!node.tagName) continue
    yield node
    yield* elements(node)
  }
}

// file: blocks ES module fetches. Bundle the page's entry points together so
// shared Starlight modules register their custom elements exactly once.
async function bundleModules(out, sources) {
  const entry = join(out, 'portable-entry.js')
  const { output } = await build({
    input: entry,
    write: false,
    plugins: [
      {
        name: 'portable-entry',
        resolveId(id) {
          if (id === entry) return entry
        },
        load(id) {
          if (id === entry)
            return sources.map((p) => 'import ' + JSON.stringify('./' + p)).join('\n')
        }
      }
    ],
    output: { format: 'es', codeSplitting: false, minify: true }
  })
  const [chunk] = output
  if (
    output.length !== 1 ||
    chunk.type !== 'chunk' ||
    chunk.imports.length ||
    chunk.dynamicImports.length ||
    chunk.code.toLowerCase().includes('</script')
  ) {
    throw Error('Cannot inline documentation modules: ' + sources.join(', '))
  }
  return chunk.code
}

// Directory indexes are implicit over HTTP but must be explicit on file:.
// Limit rewriting to site-relative URLs emitted by Astro and Starlight.
export async function makePortable(out, base) {
  const mount = base.endsWith('/') ? base : base + '/'
  const pages = new Set(globSync('**/index.html', { cwd: out }).map((p) => p.split(sep).join('/')))
  const bundles = new Map()
  const versions = new Map()
  for (const page of pages) {
    const file = join(out, page)
    const document = parse(readFileSync(file, 'utf8'))
    const modules = []
    for (const node of elements(document)) {
      const attr = node.attrs.find((a) => a.name === 'href' || a.name === 'src')
      // Public preview and index scripts have stable filenames. A content
      // version keeps cached pre-migration copies from mixing with new pages.
      if (node.tagName === 'script' && attr?.value.match(/^(\.\.\/)*assets\/[\w-]+\.js$/)) {
        const src = posix.join(posix.dirname(page), attr.value)
        if (!versions.has(src))
          versions.set(src, hash('sha256', readFileSync(join(out, src))).slice(0, 12))
        attr.value += '?v=' + versions.get(src)
      }
      if (!attr?.value.startsWith(mount) || attr.value.startsWith('//')) continue
      const url = new URL(attr.value, 'https://local.invalid')
      if (!url.pathname.startsWith(mount)) continue
      const target = url.pathname.slice(mount.length)
      const has = (name, value) => node.attrs.some((a) => a.name === name && a.value === value)
      if (node.tagName === 'link' && has('rel', 'modulepreload')) {
        tree.detachNode(node)
      } else if (node.tagName === 'script' && has('type', 'module')) {
        modules.push({ node, target })
      } else {
        const index = posix.join(target, 'index.html')
        const path = pages.has(index) ? index : target
        attr.value = posix.relative(posix.dirname(page), path) + url.search + url.hash
      }
    }
    if (modules.length) {
      const sources = modules.map(({ target }) => target)
      const key = JSON.stringify(sources)
      if (!bundles.has(key)) bundles.set(key, await bundleModules(out, sources))
      const [first, ...rest] = modules
      first.node.attrs = first.node.attrs.filter((a) => a.name !== 'src')
      tree.insertText(first.node, bundles.get(key))
      for (const { node } of rest) tree.detachNode(node)
    }
    writeFileSync(file, serialize(document))
  }
}
