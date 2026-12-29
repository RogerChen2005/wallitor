import { describe, expect, it } from 'vitest'
import { filterWallpapers, toggleSelection, droppedFiles, cleanTags, mediaName } from '@/ts/library'
import { layout, reasons } from '@/ts/status'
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
  it('combines type, favorites, tags and free-text search', () => {
    const favorite = {
      ...html,
      config: { ...html.config, favorite: true, tags: cleanTags([' Dusk ', 'Dusk', '', '秋']) }
    }
    expect(favorite.config.tags).toEqual(['Dusk', '秋'])
    const library = [favorite, video]
    expect(filterWallpapers(library, 'dusk', { favorites: true, type: 'html', tag: '秋' })).toEqual(
      [favorite]
    )
    expect(filterWallpapers(library, '', { favorites: true, type: 'video', tag: '' })).toEqual([])
    expect(
      filterWallpapers(library, '', { favorites: false, type: 'all', tag: 'unknown' })
    ).toEqual([])
  })
  it('accepts unique supported drops without stripping dots from a title', () => {
    const path = 'D:\\Test\\Clip.1.MP4'
    expect(droppedFiles([path, path, 'x.exe', 'file.htm', 'test.mp4.txt'])).toEqual([
      path,
      'file.htm'
    ])
    expect(mediaName(path)).toBe('Clip.1')
  })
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

it('keeps monitor offsets and aspect ratios across negative coordinates', () => {
  const positions = layout([
    { id: 'A', primary: true, x: 0, y: 0, width: 100, height: 100 },
    { id: 'B', primary: false, x: -100, y: -100, width: 100, height: 100 }
  ])
  expect(positions).toEqual([
    { left: '50%', top: '50%', width: '25%', height: '50%' },
    { left: '25%', top: '0%', width: '25%', height: '50%' }
  ])
  expect(layout([])).toEqual([])
})

it('lists just the matching display and battery for a mixed span', () => {
  const state = {
    battery: true,
    maximized: true,
    fullscreen: true,
    sources: [
      {
        display: 'A',
        kind: 'fullscreen' as const,
        program: 'A.exe',
        title: 'Game',
        class: '',
        pid: 101
      },
      {
        display: 'B',
        kind: 'maximized' as const,
        program: '',
        title: '',
        class: 'WindowB',
        pid: 102
      }
    ]
  }
  expect(reasons(state, 'B')).toEqual([{ text: '窗口最大化 · WindowB' }, { text: '正在使用电池' }])
  expect(reasons(state, 'A')).toEqual([
    { text: '全屏 · Game · A.exe', program: 'A.exe' },
    { text: '正在使用电池' }
  ])
})
