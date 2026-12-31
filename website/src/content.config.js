import { defineCollection } from 'astro:content'
import { docsSchema } from '@astrojs/starlight/schema'
import { generate } from '../lib/documents.js'

// The same Markdown source supplies the desktop SDK, Starlight and offline search.
export const collections = {
  docs: defineCollection({
    schema: docsSchema(),
    loader: {
      name: 'wallitor-guides',
      async load({ store, parseData }) {
        store.clear()
        for (const doc of generate()) {
          if (doc.id === 'home') continue
          const id = doc.dest.replace('/index.html', '')
          const headings = (doc.toc ?? []).map((h) => ({
            depth: h.sub ? 3 : 2,
            slug: h.hash,
            text: h.headline
          }))
          const data = await parseData({
            id,
            data: {
              title: doc.title,
              description: doc.description,
              ...(headings.length ? {} : { tableOfContents: false })
            }
          })
          store.set({ id, data, rendered: { html: doc.body ?? '', metadata: { headings } } })
        }
      }
    }
  })
}
