// Keep this in sync with the Windows preference parser. A portable copy can
// retain a font that is missing on this machine, so don't require a list lookup.
export function normalizeUiFont(value: unknown): string {
  if (typeof value !== 'string' || /\p{Cc}/u.test(value)) return ''
  const name = value.trim()
  return name.startsWith('@') || name.length > 128 ? '' : name
}

export function uiFontStack(value: string) {
  const family = normalizeUiFont(value)
  // With controls excluded, JSON quoting escapes double quotes and backslashes.
  // The complete family, including any commas, is a single CSS string.
  return family ? JSON.stringify(family) + ', var(--system-ui-font)' : 'var(--system-ui-font)'
}
