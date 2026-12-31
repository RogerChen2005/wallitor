import { languages, pages, locationFor } from '../../../../lib/catalog.js'

// Keep the URLs shared before the Astro migration, including deep links to headings.
export function getStaticPaths() {
  return languages.flatMap((lang) =>
    pages.filter(([id]) => id !== 'home').map(([id]) => ({ params: { lang, id } }))
  )
}
export function GET({ params: { lang, id } }) {
  const href = '../../' + locationFor(id, lang)
  return new Response(
    `<!doctype html><html lang="${lang}"><meta charset="utf-8">
<title>Wallitor</title><meta name="robots" content="noindex">
<a href="${href}">${lang === 'zh' ? '前往文档' : 'Open guide'}</a>
<script>location.replace(document.querySelector('a').href + location.search + location.hash)</script></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  )
}
