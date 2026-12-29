// Runs as the first project script in the sandbox. The frame owns its blobs,
// including the module graph. Navigating or destroying it frees the objects.
;(() => {
  const data = document.currentScript.previousElementSibling
  const files = new Map(JSON.parse(data.textContent))
  data.remove()
  const types = {
    js: 'text/javascript',
    mjs: 'text/javascript',
    css: 'text/css',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    svg: 'image/svg+xml',
    woff: 'font/woff',
    woff2: 'font/woff2',
    ttf: 'font/ttf',
    otf: 'font/otf'
  }
  const urls = new Map()
  const imports = Object.create(null)
  const key = (name) => 'wallitor:/' + encodeURI(name)
  const isScript = (name) => /\.m?js$/i.test(name)
  const pending = new Set()
  function asset(raw, from = 'index.html') {
    if (!raw || /^(?:#|data:|blob:)/i.test(raw)) return raw
    const url = new URL(raw, key(from))
    if (url.protocol !== 'wallitor:' || url.host) throw Error('Only project assets are supported')
    const name = decodeURIComponent(url.pathname.slice(1))
    if (urls.has(name)) return urls.get(name) + url.hash
    if (!files.has(name) || pending.has(name)) throw Error('Missing or circular asset ' + name)
    pending.add(name)
    const ext = name.split('.').pop().toLowerCase()
    const type = types[ext]
    if (!type) throw Error('Unsupported asset')
    const content = files.get(name)
    let body
    if (isScript(name)) body = content
    else if (ext === 'css') body = css(content, name)
    else
      body = Uint8Array.fromBase64
        ? Uint8Array.fromBase64(content)
        : Uint8Array.from(atob(content), (ch) => ch.charCodeAt(0))
    const objectUrl = URL.createObjectURL(new Blob([body], { type }))
    urls.set(name, objectUrl)
    files.delete(name)
    pending.delete(name)
    return objectUrl + url.hash
  }
  function css(source, from) {
    return source.replace(
      /\/\*[\s\S]*?\*\/|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]+))\s*\)|@import\s+["']([^"']+)["']/gi,
      (full, dbl, single, plain, sheet) => {
        const target = dbl ?? single ?? plain ?? sheet
        if (!target || /^(?:#|data:|blob:)/i.test(target)) return full
        const url = asset(target.trim(), from)
        return (sheet ? '@import ' : '') + 'url("' + url.replaceAll('"', '%22') + '")'
      }
    )
  }
  for (const name of files.keys()) {
    if (!isScript(name)) continue
    const src = asset(name)
    imports[key(name)] = src
    imports['./' + encodeURI(name)] = src
  }
  const map = document.createElement('script')
  map.type = 'importmap'
  map.textContent = JSON.stringify({ imports })
  document.head.append(map)

  const doc = new DOMParser().parseFromString(files.get('index.html'), 'text/html')
  files.delete('index.html')
  for (const el of doc.querySelectorAll(
    'script[src],img[src],link[rel~="stylesheet"][href],link[rel~="modulepreload"][href]'
  )) {
    const attr = el.localName === 'link' ? 'href' : 'src'
    el.setAttribute(attr, asset(el.getAttribute(attr)))
  }
  for (const el of doc.querySelectorAll('style')) el.textContent = css(el.textContent)
  for (const el of doc.querySelectorAll('[style]'))
    el.setAttribute('style', css(el.getAttribute('style')))
  // Only expose the generated table, never a path resolver into the host.
  window.wallitorAsset = (name) => asset(name)
  document.write(doc.documentElement.outerHTML)
})()
