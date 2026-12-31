import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { test } from 'node:test'
import MarkdownIt from 'markdown-it'
import { parse } from 'parse5'
import { catalog, examples, locationFor, pages } from '../lib/catalog.js'

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist')
const read = (file) => readFileSync(join(dist, file), 'utf8')
const files = new Set(
  readdirSync(dist, { recursive: true }).map((file) => file.split(sep).join('/'))
)
const locales = { zh: 'zh-CN', en: 'en' }
const publicBase = (process.env.WALLITOR_PUBLIC_URL || 'https://wallitor.cast1e.top/').replace(/\/?$/, '/')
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
      const file = locationFor(id, lang)
      expected.push(file)
      const doc = site.get(file)
      assert.ok(doc, file)
      const html = doc.tags.find((t) => t.tag === 'html').attrs
      assert.equal(html.lang, locale, file)
      const canonical = doc.tags.filter((t) => t.attrs.rel === 'canonical')
      const published = (language) =>
        publicBase + locationFor(id, language).replace(/index\.html$/, '')
      assert.deepEqual(
        canonical.map((t) => t.attrs.href),
        [published(lang)],
        file
      )
      const alternates = doc.tags.filter((t) => t.attrs.rel === 'alternate')
      assert.ok(
        alternates.some((t) => t.attrs.hreflang === locales[other]),
        file
      )
      for (const { attrs } of alternates) {
        const language = { 'zh-CN': 'zh', en: 'en', 'x-default': 'zh' }[attrs.hreflang]
        assert.ok(language, file + ' → ' + attrs.hreflang)
        assert.equal(attrs.href, published(language), file)
      }
      const switcher = doc.tags.find((t) => t.tag === 'a' && t.attrs.hreflang === locales[other])
      assert.equal(resolveLink(file, switcher?.attrs.href), locationFor(id, other))
      const workshop = doc.tags.filter((t) => t.tag === 'a' && t.attrs.class?.split(' ').includes('workshop-link'))
      assert.deepEqual(
        workshop.map((t) => t.attrs.href),
        ['https://wallitor.cast1e.top/workshop/' + (lang === 'en' ? '?lang=en' : '')],
        file + ' workshop link'
      )
      const current = doc.tags.filter((t) => t.attrs['aria-current'] === 'page')
      const side = doc.tags.find((t) => t.attrs.id === 'side')
      const sideTags = [...elements(side.node)]
      const sideLinks = sideTags.filter(
        (t) => t.tag === 'a' && !t.attrs.href.startsWith('https://')
      )
      assert.deepEqual(
        sideLinks.map((t) => resolveLink(file, t.attrs.href)),
        pages.map(([page]) => locationFor(page, lang)),
        file + ' sidebar'
      )
      for (const item of sideLinks)
        assert.ok(
          [...elements(item.node)].some((t) => t.tag === 'svg'),
          file + ' sidebar icons'
        )
      assert.ok(
        sideTags.some((t) => t.attrs.href === catalog(lang).release),
        file + ' release link'
      )
      assert.deepEqual(
        current.map((t) => resolveLink(file, t.attrs.href)),
        [file]
      )
    }
  }
  const documents = [...site.keys()].filter((file) => file.endsWith('index.html'))
  assert.deepEqual(documents.sort(), expected.sort())
})

test('old bilingual bookmarks have static links and preserve fragments when redirecting', () => {
  const redirects = []
  for (const lang of Object.keys(locales)) {
    for (const [id] of pages) {
      if (id === 'home') continue
      const file = `docs/${lang}/${id}.html`
      redirects.push(file)
      const doc = site.get(file)
      assert.ok(doc, file)
      const link = doc.tags.find((t) => t.tag === 'a')
      assert.equal(resolveLink(file, link?.attrs.href), locationFor(id, lang), file)
      const script = doc.tags.find((t) => t.tag === 'script')
      assert.ok(script && text(script.node).includes('location.hash'), file)
    }
  }
  const legacy = [...site.keys()].filter((file) => !file.endsWith('index.html'))
  assert.deepEqual(legacy.sort(), redirects.sort())
})

test('relative links, scripts, images and fragment targets resolve offline', () => {
  for (const [file, { tags, ids, idCount }] of site) {
    assert.equal(ids.size, idCount, 'Duplicate ID in ' + file)
    for (const { tag, attrs } of tags) {
      // Search engine metadata is absolute. All actual navigation must work offline.
      if (tag === 'link' && ['canonical', 'alternate'].includes(attrs.rel)) continue
      if (tag === 'script' && attrs.type === 'module')
        assert.ok(!attrs.src, file + ' external module')
      if (tag === 'link') assert.notEqual(attrs.rel, 'modulepreload', file + ' module preload')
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
      const file = locationFor(id, lang)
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
    const { tags } = site.get(locationFor('api', lang))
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
      const doc = site.get(url)
      assert.ok(doc, url)
      const { tags } = doc
      const scripts = tags.filter((t) => t.tag === 'script' && t.attrs.src)
      const searchScripts = scripts
        .map(({ attrs }) => resolveLink(url, attrs.src))
        .filter((path) => /^assets\/(minisearch|search(-[a-z]+)?)\.js$/.test(path))
      assert.deepEqual(
        searchScripts,
        ['assets/minisearch.js', 'assets/search-' + lang + '.js', 'assets/search.js'],
        url
      )
      const article = id !== 'home' && id !== 'examples'
      const headings = tags.filter((t) => t.tag === 'h1')
      assert.equal(headings.length, 1, url)
      if (article) {
        // Starlight renders a second heading for its own table of contents.
        const body = tags.find((t) => t.attrs.class === 'prose')
        headings.push(...[...elements(body.node)].filter((t) => /^h[23]$/.test(t.tag)))
      }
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
        if (i) assert.ok(heading.attrs.id, url + ' → ' + names[i])
        check(names[i], i ? heading.attrs.id : '', body)
      })
      if (id === 'examples') {
        for (const { id, label, sub } of samples) check(label, id, sub + ' ' + id)
      }
    }
    assert.deepEqual([...entries.keys()], [], 'Stale search URLs')
  }
})
