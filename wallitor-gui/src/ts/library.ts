import type { Cell } from './types'

export function filterWallpapers(items: Cell[], search: string) {
  const keyword = search.trim().toLowerCase()
  return items.filter(({ config }) => {
    const type = config.info.media_type === 'html' ? 'html 网页' : 'video 视频'
    return [config.name, config.info.description, config.info.entry_point, type].some((value) =>
      value.toLowerCase().includes(keyword)
    )
  })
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
