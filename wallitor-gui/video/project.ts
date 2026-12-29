import { parse } from 'es-module-lexer/js'
import bootstrap from './projectFrame.js?raw'

const utf8 = new TextDecoder('utf-8', { fatal: true })

// A blob: URL has no relative directory. Give each local module a stable
// specifier in the frame's import map, including for cycles and re-exports.
function moduleSource(source: string, path: string) {
  if (!source.includes('import') && !source.includes('export')) return source
  const result: string[] = []
  let pos = 0
  for (const item of parse(source)[0]) {
    const spec = item.n
    if (!spec || !/^\.\.?\//.test(spec)) continue
    const resolved = new URL(spec, 'wallitor:/' + encodeURI(path))
    const value = resolved.protocol + resolved.pathname
    result.push(source.slice(pos, item.s), item.d < 0 ? value : JSON.stringify(value))
    pos = item.e
  }
  return result.join('') + source.slice(pos)
}

function encode(bytes: Uint8Array) {
  if ('toBase64' in bytes && typeof bytes.toBase64 === 'function') return bytes.toBase64() as string
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 16384)
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 16384)))
  return btoa(chunks.join(''))
}

// Rust already checks file types, sizes and paths. A single binary message
// preserves the validated snapshot across a concurrent agent update.
export function projectDocument(data: ArrayBuffer) {
  const view = new DataView(data)
  if (view.byteLength < 4 || view.getUint32(0) !== 0x574c5031)
    throw new Error('wallitor:badProject')
  const entries: [string, string][] = []
  let offset = 4
  while (offset < view.byteLength) {
    if (view.byteLength - offset < 8) throw new Error('wallitor:badProject')
    const nameLength = view.getUint32(offset, true)
    const length = view.getUint32(offset + 4, true)
    offset += 8
    if (!nameLength || offset + nameLength + length > data.byteLength)
      throw new Error('wallitor:badProject')
    const name = utf8.decode(new Uint8Array(data, offset, nameLength))
    offset += nameLength
    const content = new Uint8Array(data, offset, length)
    offset += length
    const value = /\.m?js$/i.test(name)
      ? moduleSource(utf8.decode(content), name)
      : /\.(html|css)$/i.test(name)
        ? utf8.decode(content)
        : encode(content)
    entries.push([name, value])
  }
  if (!entries.some(([name]) => name === 'index.html')) throw new Error('wallitor:badProject')
  // Author markup is parsed in the sandbox only. Escape all '<' characters
  // so neither file names nor file contents can end the data block.
  const payload = JSON.stringify(entries).replace(/</g, '\\u003c')
  return (
    '<script type="application/json">' + payload + '</script><script>' + bootstrap + '</script>'
  )
}
