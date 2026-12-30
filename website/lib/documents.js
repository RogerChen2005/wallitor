import { readFileSync } from 'node:fs'
import { catalog, languages, locationFor, pages } from './catalog.js'
import { article } from './markdown.js'

export function generate() {
  const { version } = JSON.parse(readFileSync('../wallitor-gui/package.json', 'utf8'))
  return languages.flatMap((lang) => {
    const site = catalog(lang)
    const { zh, links, samples } = site
    return pages.map(([id], idx) => {
      const dest = links[id].url
      const root = '../'.repeat(dest.split('/').length - 1)
      const other = locationFor(id, zh ? 'en' : 'zh')
      const section = site.nav.find((group) => group.entries.some((page) => page.id === id)).label
      const data = {
        ...site,
        id,
        root,
        dest,
        other,
        version,
        section,
        previous: links[pages[idx - 1]?.[0]],
        next: links[pages[idx + 1]?.[0]]
      }
      if (id === 'home') {
        data.featuredScene = samples.find((item) => item.id === 'aurora')
        data.title = zh ? 'Wallitor 文档' : 'Wallitor Docs'
        data.description = zh
          ? '在 Windows 上使用、创作和分享动态壁纸。'
          : 'Use, create and share live wallpapers on Windows.'
        data.paths = [
          [
            'library',
            'images',
            zh ? '使用指南' : 'Using Wallitor',
            zh ? '管理壁纸库、设置多屏与自动暂停。' : 'Manage wallpapers and displays.'
          ],
          [
            'html',
            'code-xml',
            zh ? '创作壁纸' : 'Create a wallpaper',
            zh ? '从一份 HTML 文件开始制作动态壁纸。' : 'Build a scene in one HTML file.'
          ],
          [
            'api',
            'braces',
            zh ? 'API 参考' : 'API reference',
            zh ? '读取系统状态、音频频谱和图标位置。' : 'Use system data and audio bands.'
          ]
        ].map(([key, icon, label, sub]) => ({ url: links[key].url, icon, label, sub }))
      } else if (id === 'examples') {
        data.title = zh ? '壁纸示例' : 'Wallpaper examples'
        data.description = zh
          ? '预览内置壁纸，下载 HTML 源文件，在本地修改并导入 Wallitor。'
          : 'Preview the built-in wallpapers. Download the HTML, edit it locally and import it into Wallitor.'
      } else {
        Object.assign(data, article(id, site))
      }
      const add = (name, text, hash = '') => ({
        name,
        page: links[id].label,
        text,
        url: dest + (hash ? '#' + hash : '')
      })
      data.search = data.body
        ? data.sections.map((item) => add(item.headline, item.text.trim(), item.hash))
        : [add(data.title, data.description)]
      if (id === 'examples')
        data.search.push(
          ...samples.map((item) => add(item.label, item.sub + ' ' + item.id, item.id))
        )
      return data
    })
  })
}
