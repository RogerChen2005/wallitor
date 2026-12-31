import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import { fileURLToPath } from 'node:url'
import { globSync, writeFileSync } from 'node:fs'
import { generateAssets } from './lib/assets.js'
import { generate } from './lib/documents.js'
import { languages, groups, catalog } from './lib/catalog.js'
import { makePortable } from './lib/portable.js'

const publicUrl = new URL(process.env.WALLITOR_PUBLIC_URL || 'https://wallitor.cast1e.top/')
const base = publicUrl.pathname.replace(/\/?$/, '/')

function prepare({ addWatchFile, command }) {
  if (command === 'dev') {
    for (const path of globSync([
      'content/*/*.md',
      'src/assets/*.js',
      'lib/*.js',
      '../docs/html-api*.md',
      '../examples/*.html',
      '../wallitor-gui/src/assets/examples/*.jpg',
      '../wallitor-gui/video/{frame.js,demoSnapshots.json}',
      '../wallitor-gui/package.json',
      '../skills/wallitor/{schema.json,wallitor.d.ts,templates/clock.html}'
    ]))
      addWatchFile(new URL(path.replaceAll('\\', '/'), import.meta.url))
  }
  generateAssets('.generated')
  const docs = generate()
  for (const lang of languages) {
    const index = docs.filter((d) => d.lang === lang).flatMap((d) => d.search)
    writeFileSync(
      '.generated/assets/search-' + lang + '.js',
      'window.wallitorIndex = ' + JSON.stringify(index) + ';\n'
    )
  }
}

const zh = catalog('zh').links
const en = catalog('en').links
export default defineConfig({
  site: publicUrl.origin,
  base,
  output: 'static',
  // A hovered download or guide should not start a second background fetch.
  prefetch: false,
  publicDir: '.generated',
  trailingSlash: 'always',
  vite: { build: { assetsInlineLimit: 32768 } },
  integrations: [
    starlight({
      title: 'Wallitor',
      favicon: '/assets/logo.svg',
      defaultLocale: 'root',
      locales: { root: { label: '简体中文', lang: 'zh-CN' }, en: { label: 'English', lang: 'en' } },
      disable404Route: true,
      pagefind: false,
      expressiveCode: false,
      sidebar: groups.map(([label, english, ids]) => ({
        label,
        translations: { en: english },
        items: ids
          .filter((id) => id !== 'home')
          .map((id) => ({
            slug: zh[id].url.replace('/index.html', ''),
            label: zh[id].label,
            translations: { en: en[id].label }
          }))
      })),
      components: {
        Header: './src/components/DocsHeader.astro',
        MarkdownContent: './src/components/Guide.astro',
        Sidebar: './src/components/Sidebar.astro'
      },
      customCss: ['./src/styles/docs.css']
    }),
    {
      name: 'wallitor-assets',
      hooks: {
        'astro:config:setup': prepare,
        'astro:build:done': async ({ dir }) => {
          await makePortable(fileURLToPath(dir), base)
        }
      }
    }
  ]
})
