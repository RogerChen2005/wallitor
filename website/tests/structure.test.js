import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { test } from 'node:test'
import MarkdownIt from 'markdown-it'
import { parse } from 'parse5'
import { catalog, examples, pages } from '../lib/catalog.js'

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist')
const read = (file) => readFileSync(join(dist, file), 'utf8')
const files = new Set(
  readdirSync(dist, { recursive: true }).map((file) => file.split(sep).join('/'))
)
const locales = { zh: 'zh-CN', en: 'en' }
const sampleIds = examples.map(([id]) => id)
const schema = JSON.parse(readFileSync(join(root, '../skills/wallitor/schema.json'), 'utf8'))
const articles = pages.map(([id]) => id).filter((id) => !['home', 'examples', 'api'].includes(id))
const md = new MarkdownIt()

function* elements(node) {
  if (node.tagName) {
    const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]))
    yield { tag: node.tagName, attrs, node }
  }
  for (const child of node.childNodes ?? []) yield* elements(child)
  if (node.content) yield* elements(node.content) // Include inert preview metadata in <template>.
}

function text(node) {
  return node.nodeName === '#text' ? node.value : node.childNodes.map(text).join('')
}

function data(file, key) {
  // Read only JSON. A generated JS file should never need to execute in this test.
  const prefix = 'window.' + key + ' = '
  const js = read(file).trim()
  assert.ok(js.startsWith(prefix) && js.endsWith(';'), file)
  return JSON.parse(js.slice(prefix.length, -1))
}

const site = new Map()
for (const file of files) {
  if (!file.endsWith('.html') || /^(downloads|previews)\//.test(file)) continue
  const tags = [...elements(parse(read(file)))]
  const ids = tags.flatMap(({ attrs }) => (attrs.id ? [attrs.id] : []))
  site.set(file, { tags, ids: new Set(ids), idCount: ids.length })
}

// A non-root mount catches absolute links and too many ../ segments.
const base = new URL('https://docs.invalid/mounted/')
function resolveLink(from, value) {
  const hint = from + ' → ' + value
  assert.ok(value && !/^(?:[a-z]+:|[/\\])/i.test(value), hint)
  const url = new URL(value, new URL(from, base))
  assert.ok(url.href.startsWith(base.href), hint)
  const target = decodeURIComponent(url.pathname.slice(base.pathname.length))
  assert.ok(files.has(target), hint)
  if (url.hash) assert.ok(site.get(target)?.ids.has(decodeURIComponent(url.hash.slice(1))), hint)
  return target
}

test('every guide has a matching translation, navigation entry and alternate URL', () => {
  const expected = []
  for (const [lang, locale] of Object.entries(locales)) {
    const other = lang === 'zh' ? 'en' : 'zh'
    const sources = readdirSync(join(root, 'content', lang)).filter((name) => name.endsWith('.md'))
    assert.deepEqual(sources.sort(), articles.map((id) => id + '.md').sort())
    for (const [id] of pages) {
      const route = (language) =>
        id === 'home'
          ? language === 'zh'
            ? 'index.html'
            : 'en/index.html'
          : `docs/${language}/${id}.html`
      const file = route(lang)
      expected.push(file)
      const doc = site.get(file)
      assert.ok(doc, file)
      const html = doc.tags.find((t) => t.tag === 'html').attrs
      assert.equal(html.lang, locale, file)
      assert.equal(html['data-page'], id, file)
      const alternate = doc.tags.find((t) => t.attrs.rel === 'alternate')?.attrs
      assert.equal(alternate?.hreflang, locales[other], file)
      assert.equal(resolveLink(file, alternate.href), route(other))
      const current = doc.tags.filter((t) => t.attrs['aria-current'] === 'page')
      assert.deepEqual(
        current.map((t) => resolveLink(file, t.attrs.href)),
        [file]
      )
    }
  }
  assert.deepEqual([...site.keys()].sort(), expected.sort())
})

test('relative links, scripts, images and fragment targets resolve offline', () => {
  for (const [file, { tags, ids, idCount }] of site) {
    assert.equal(ids.size, idCount, 'Duplicate ID in ' + file)
    for (const { tag, attrs } of tags) {
      for (const key of ['href', 'src', 'poster', 'data-guide']) {
        if (!(key in attrs)) continue
        if (tag === 'a' && key === 'href' && attrs.href.startsWith('https://')) continue
        resolveLink(file, attrs[key])
      }
      for (const key of ['data-preview', 'data-scene']) {
        if (key in attrs) assert.ok(sampleIds.includes(attrs[key]), file + ' → ' + attrs[key])
      }
    }
  }
})

test('downloads and covers are verbatim copies of the reviewed project files', () => {
  const copies = new Map([
    ['downloads/clock.html.txt', 'skills/wallitor/templates/clock.html'],
    ['downloads/schema.json.txt', 'skills/wallitor/schema.json'],
    ['downloads/wallitor.d.ts.txt', 'skills/wallitor/wallitor.d.ts']
  ])
  assert.equal(sampleIds.length, 7)
  for (const id of sampleIds) {
    copies.set('downloads/' + id + '.html.txt', 'examples/' + id + '.html')
    copies.set('covers/' + id + '.jpg', 'wallitor-gui/src/assets/examples/' + id + '.jpg')
  }
  for (const [file, source] of copies) {
    const original = readFileSync(join(root, '..', source))
    assert.ok(original.equals(readFileSync(join(dist, file))), file + ' differs from ' + source)
  }
  const sources = data('assets/sources.js', 'wallitorSources')
  assert.deepEqual(
    Object.keys(sources)
      .map((x) => x + '.txt')
      .sort(),
    readdirSync(join(dist, 'downloads')).sort()
  )
  for (const [name, source] of Object.entries(sources)) {
    assert.equal(source, read('downloads/' + name + '.txt'), name)
  }
  for (const lang of Object.keys(locales)) {
    const links = new Set()
    for (const id of ['examples', 'api']) {
      const file = `docs/${lang}/${id}.html`
      for (const { attrs } of site.get(file).tags) {
        if ('download' in attrs && attrs.href) {
          const dest = resolveLink(file, attrs.href)
          assert.equal(dest, 'downloads/' + attrs.download + '.txt')
          links.add(dest)
        }
      }
    }
    for (const path of copies.keys())
      if (path.startsWith('downloads/')) assert.ok(links.has(path), path)
  }
})

test('the API index, reference tables and preview data cover the same channels as Rust', () => {
  const keys = schema.channels.map(({ key }) => key)
  assert.equal(new Set(keys).size, keys.length)
  const samples = data('assets/sample-data.js', 'wallitorDemo')
  assert.deepEqual(Object.keys(samples).sort(), [...keys].sort())
  for (const lang of Object.keys(locales)) {
    const { tags } = site.get(`docs/${lang}/api.html`)
    const index = tags.find((t) => t.attrs.class === 'api-index')
    const types = [...elements(index.node)].filter((t) => t.tag === 'code').map((t) => text(t.node))
    const expected = schema.channels.flatMap(({ key, type }) => [key, type])
    assert.deepEqual(types, expected, lang)
    const body = tags.find((t) => t.attrs.class === 'prose')
    const rows = [...elements(body.node)].filter((t) => t.tag === 'tr')
    const names = new Set(
      rows
        .map(({ node }) => node.childNodes.find((n) => n.tagName === 'td'))
        .filter(Boolean)
        .map(text)
    )
    for (const key of keys) assert.ok(names.has(key), lang + ' missing ' + key)
  }
})

test('previews restrict network access before running any script and use the Rust demo data', () => {
  const fixture = readFileSync(join(root, '../wallitor-gui/video/demoSnapshots.json'), 'utf8')
  assert.deepEqual(data('assets/sample-data.js', 'wallitorDemo'), JSON.parse(fixture))
  const prelude = data('assets/prelude.js', 'wallitorPrelude')
  const sources = data('assets/sources.js', 'wallitorSources')
  const bridge = readFileSync(join(root, '../wallitor-gui/video/frame.js'), 'utf8').replaceAll(
    '\r\n',
    '\n'
  )
  for (const id of sampleIds) {
    const file = id + '.html'
    const tags = [...elements(parse(prelude + sources[file].replace(/^\s*<!doctype html>/i, '')))]
    const meta = tags.findIndex(
      (t) => t.attrs['http-equiv']?.toLowerCase() === 'content-security-policy'
    )
    const script = tags.findIndex((t) => t.tag === 'script')
    assert.ok(meta >= 0 && meta < script, file)
    assert.equal(text(tags[script].node), bridge, file)
    assert.equal(tags[script].attrs['data-fps'], '24')
    assert.equal(
      tags[script].attrs['data-channels'],
      schema.channels.map(({ key, periodMs }) => `${key}:${periodMs}`).join(','),
      file
    )
    const directives = tags[meta].attrs.content
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
    assert.deepEqual(
      directives.sort(),
      [
        "default-src 'none'",
        "connect-src 'none'",
        "script-src 'unsafe-inline'",
        "style-src 'unsafe-inline'",
        'img-src data: blob:',
        'font-src data:',
        "base-uri 'none'",
        "form-action 'none'",
        "frame-src 'none'",
        "worker-src 'none'"
      ].sort(),
      file
    )
  }
})

// Check the independent Markdown source, not just agreement between two
// potentially stale build artifacts. Fenced snippets are excluded from search.
function sourceSections(id, lang) {
  const file =
    id === 'api'
      ? '../docs/html-api' + (lang === 'zh' ? '-cn' : '') + '.md'
      : `content/${lang}/${id}.md`
  const tokens = md.parse(readFileSync(join(root, file), 'utf8'), {})
  const sections = []
  for (const [i, token] of tokens.entries()) {
    if (token.type !== 'inline') continue
    if (tokens[i - 1]?.type === 'heading_open') {
      sections.push({ title: token.content, body: [] })
    } else {
      // Standalone API guides have an extra navigation row above the introduction.
      if (id === 'api' && sections.length === 1 && token.content.includes('wallitor.d.ts')) continue
      sections.at(-1).body.push(token.children.map((child) => child.content).join(''))
    }
  }
  return sections
}

test('each language indexes its source text and examples at their rendered routes', () => {
  for (const lang of Object.keys(locales)) {
    const { links, samples } = catalog(lang)
    const index = data('assets/search-' + lang + '.js', 'wallitorIndex')
    const entries = new Map(index.map((item) => [item.url, item]))
    assert.equal(entries.size, index.length, 'Duplicate search URL for ' + lang)
    for (const { id, label, url } of Object.values(links)) {
      const { tags } = site.get(url)
      const article = id !== 'home' && id !== 'examples'
      const headings = tags.filter(
        (t) => t.tag === 'h1' || (article && t.attrs.id && /^h[23]$/.test(t.tag))
      )
      const names = headings.map((t) => text(t.node).trim())
      const source = article ? sourceSections(id, lang) : null
      if (article)
        assert.deepEqual(
          names,
          source.map((section) => section.title),
          url
        )
      function check(name, hash, body) {
        const target = url + (hash ? '#' + hash : '')
        const hit = entries.get(target)
        assert.equal(hit?.name, name, target)
        assert.equal(hit.text, body, target)
        assert.equal(hit.page, label, target)
        if (hash) assert.ok(site.get(url).ids.has(hash), target)
        entries.delete(target)
      }
      headings.forEach((heading, i) => {
        const body = source
          ? source[i].body.join(' ').trim()
          : tags.find((t) => t.attrs.name === 'description').attrs.content
        check(names[i], heading.attrs.id, body)
      })
      if (id === 'examples') {
        for (const { id, label, sub } of samples) check(label, id, sub + ' ' + id)
      }
    }
    assert.deepEqual([...entries.keys()], [], 'Stale search URLs')
  }
})
