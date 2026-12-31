import { readFileSync } from 'node:fs'
import MarkdownIt from 'markdown-it'
import anchor from 'markdown-it-anchor'
import hljs from 'highlight.js/lib/core'
import html from 'highlight.js/lib/languages/xml'
import js from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import powershell from 'highlight.js/lib/languages/powershell'
import css from 'highlight.js/lib/languages/css'

for (const [name, fn] of Object.entries({ js, css, json, html, powershell }))
  hljs.registerLanguage(name, fn)

// Preserve links from the shared API reference in both locales.
const sharedAnchors = new Map([
  ['运行时事件和资源', 'html-runtime-api'],
  ['布局事件', 'layout-events']
])
const md = new MarkdownIt({ html: false, typographer: false }).use(anchor, {
  level: [2, 3],
  slugify: (s) =>
    sharedAnchors.get(s) ??
    s
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
})
const escape = md.utils.escapeHtml
md.renderer.rules.fence = (tokens, index, options, { zh }) => {
  const { content, info } = tokens[index]
  const lang = info.trim().toLowerCase()
  const source = hljs.getLanguage(lang)
    ? hljs.highlight(content, { language: lang }).value
    : escape(content)
  return `<div class="snippet"><div class="code-tools"><span>${escape(lang || 'text')}</span><button type="button" class="copy" data-copy>${zh ? '复制' : 'Copy'}</button></div><pre tabindex="0"><code>${source}</code></pre></div>\n`
}
md.renderer.rules.table_open = () => '<div class="scroll-table" tabindex="0"><table>'
md.renderer.rules.table_close = () => '</table></div>\n'
md.renderer.rules.link_open = (tokens, i, options, env, self) => {
  const token = tokens[i]
  const href = token.attrGet('href')
  const match = /^([a-z-]+)\.md(#.*)?$/.exec(href)
  if (match) {
    if (!env.links[match[1]]) throw Error('Unknown page ' + href)
    token.attrSet('href', env.root + env.links[match[1]].url + (match[2] ?? ''))
  } else if (href.endsWith('/examples/tide-clock.html')) {
    token.attrSet('href', env.root + env.links.examples.url + '#tide-clock')
  } else if (/^https:\/\//.test(href)) {
    token.attrSet('rel', 'noopener noreferrer')
    token.attrSet('target', '_blank')
  }
  return self.renderToken(tokens, i, options)
}

export function article(id, site) {
  const filename =
    id === 'api'
      ? '../docs/html-api' + (site.zh ? '-cn' : '') + '.md'
      : 'content/' + site.lang + '/' + id + '.md'
  const text = readFileSync(filename, 'utf8').replaceAll('\r\n', '\n')
  const [line, ...rest] = text.trim().split('\n')
  if (!line.startsWith('# ')) throw Error(filename + ' is missing a title')
  // The standalone API file includes GitHub navigation. The site provides
  // its own language switch, downloads and links to local guides.
  if (id === 'api') {
    const nav = rest.findIndex((row) => row.includes('wallitor.d.ts'))
    if (nav !== -1) rest.splice(nav, 1)
  }
  const env = { zh: site.zh, links: site.links, root: site.root }
  const tokens = md.parse(rest.join('\n'), env)
  const title = line.slice(2)
  const toc = []
  const sections = [{ headline: title, hash: '', text: '' }]
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type === 'heading_open') {
      const headline = tokens[i + 1].content
      const hash = t.attrGet('id')
      toc.push({ headline, hash, sub: t.tag === 'h3' })
      sections.push({ headline, hash, text: '' })
      i++
    } else if (t.type === 'inline') {
      const content = t.children
        .filter((c) => c.type === 'text' || c.type === 'code_inline')
        .map((c) => c.content)
        .join('')
      sections.at(-1).text += ' ' + content
    }
  }
  const body = md.renderer.render(tokens, md.options, env)
  return { title, body, toc, sections, description: sections[0].text.trim() }
}
