import type { Cell } from './types'

export function projectFolder(entry: string) {
  return /^(project(?:-[A-Za-z0-9]+)?)\/index\.html$/.exec(entry)?.[1]
}

export const noFolder = '\u0000'

export interface LibraryFilters {
  type: 'all' | 'video' | 'html'
  folder?: string
  favorites: boolean
  tag: string
}

export function cleanTags(tags: string[]) {
  return [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))]
}

export function filterWallpapers(items: Cell[], search: string, filters?: LibraryFilters) {
  const keyword = search.trim().toLowerCase()
  return items.filter(({ config }) => {
    if (filters?.folder && (config.folder || noFolder) !== filters.folder) return false
    if (filters?.favorites && !config.favorite) return false
    if (
      filters?.type &&
      filters.type !== 'all' &&
      config.info.media_type.toLowerCase() !== filters.type
    )
      return false
    if (filters?.tag && !config.tags?.includes(filters.tag)) return false
    const type = config.info.media_type === 'html' ? 'html 网页' : 'video 视频'
    return [
      config.name,
      config.folder || '',
      config.info.description,
      config.info.entry_point,
      type,
      ...(config.tags ?? [])
    ].some((value) => value.toLowerCase().includes(keyword))
  })
}

export function mediaName(path: string) {
  return path
    .split(/[\\/]/)
    .pop()!
    .replace(/\.[^.]+$/, '')
}

export function droppedFiles(paths: string[]) {
  return [...new Set(paths)].filter(
    (path) => /\.(?:mp4|webm|mkv|flv|ts|html?|wallitor)$/i.test(path) && mediaName(path).trim()
  )
}

// Toggling search results must keep earlier picks outside the filter, in click order.
export function toggleSelection(selected: string[], visible: string[]) {
  const next = new Set(selected)
  const remove = visible.every((id) => next.has(id))
  for (const id of visible) {
    if (remove) next.delete(id)
    else next.add(id)
  }
  return [...next]
}

// Some Element Plus overlays remain mounted after closing.
export function hasVisibleModal() {
  return Array.from(document.querySelectorAll('.el-overlay, dialog[open]')).some(
    (overlay) => overlay.getClientRects().length > 0
  )
}
