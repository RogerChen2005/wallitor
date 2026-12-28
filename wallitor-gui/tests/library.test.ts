import { describe, expect, it } from 'vitest'
import { filterWallpapers, toggleSelection } from '@/ts/library'
import type { Cell } from '@/ts/types'

function wallpaper(name: string, type: 'html' | 'video'): Cell {
  return {
    path: name,
    img: '',
    config: {
      name,
      option: { mute: true },
      info: {
        media_type: type,
        description: type === 'html' ? 'Red maples' : '',
        entry_point: type === 'html' ? 'autumn-canal.htm' : 'lake.webm',
        created: 1
      }
    }
  }
}

describe('library and queue search', () => {
  const html = wallpaper('暮秋灯舟', 'html')
  const video = wallpaper('Aurora', 'video')
  const items = [html, video]
  it('matches titles, descriptions, filenames and both languages for media types', () => {
    for (const query of ['暮秋', ' MAPLES ', 'canal', 'html', '网页']) {
      expect(filterWallpapers(items, query)).toEqual([html])
    }
    for (const query of ['Aurora', 'webm', 'Video', '视频']) {
      expect(filterWallpapers(items, query)).toEqual([video])
    }
    expect(filterWallpapers(items, 'missing')).toEqual([])
  })
  it('keeps the underlying library order intact when sorting results', () => {
    const results = filterWallpapers(items, '  ')
    expect(results.reverse()).toEqual([video, html])
    expect(items).toEqual([html, video])
  })
})

describe('batch selection', () => {
  it('appends the unselected results without duplicates or reordering earlier picks', () => {
    const selected = ['D', 'B']
    expect(toggleSelection(selected, ['A', 'B', 'C'])).toEqual(['D', 'B', 'A', 'C'])
    expect(selected).toEqual(['D', 'B'])
  })
  it('toggles just the filtered results and supports changing click order', () => {
    const remaining = toggleSelection(['D', 'B', 'A', 'C'], ['A', 'B'])
    expect(remaining).toEqual(['D', 'C'])
    expect(toggleSelection(remaining, [])).toEqual(remaining)
    expect(toggleSelection(toggleSelection(remaining, ['D']), ['D'])).toEqual(['C', 'D'])
  })
})
