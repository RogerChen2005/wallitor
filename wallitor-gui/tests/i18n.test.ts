import { afterEach, describe, expect, it } from 'vitest'
import { errorMessage, locale, t, wallpaperCount } from '@/i18n'
import zhCN from '@/i18n/zh-CN'
import en from '@/i18n/en'

afterEach(() => {
  locale.value = 'zh-CN'
})

describe('translations', () => {
  it('keeps every message and its placeholders in sync', () => {
    const params = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? []
    expect(Object.keys(en).sort()).toEqual(Object.keys(zhCN).sort())
    for (const key of Object.keys(zhCN) as (keyof typeof zhCN)[]) {
      expect(en[key].trim(), key).not.toBe('')
      expect(zhCN[key].trim(), key).not.toBe('')
      expect(params(en[key]), key).toEqual(params(zhCN[key]))
    }
  })

  it('translates native and player errors, including nested failures, without losing details', () => {
    const error = new Error('wallitor:readWallpaper|wallitor:htmlSize')
    expect(errorMessage(error)).toContain('不能超过 20 MiB')
    locale.value = 'en'
    expect(errorMessage(error)).toContain('cannot exceed 20 MiB')
    expect(errorMessage('wallitor:videoFailed')).toContain('codec')
    expect(errorMessage('wallitor:readFile|filename | OS error')).toContain('filename | OS error')
    expect(errorMessage('wallitor:unknown|detail')).toBe('wallitor:unknown|detail')
    expect(errorMessage('system failure')).toBe('system failure')
  })

  it('covers every native error code and player exception', () => {
    const sources = import.meta.glob(
      ['../src-tauri/src/**/*.rs', '../video/*.ts', '../src/ts/playback.ts'],
      {
        query: '?raw',
        import: 'default',
        eager: true
      }
    )
    const codes = new Set<string>()
    for (const [path, source] of Object.entries(sources)) {
      const code = path.endsWith('.rs') ? /"wallitor:(\w+)/g : /new Error\('wallitor:(\w+)/g
      for (const [, key] of String(source).matchAll(code)) codes.add(key)
    }
    expect(codes).toContain('badFps')
    expect(codes).toContain('videoFailed')
    for (const key of codes) expect(Object.hasOwn(zhCN, key), key).toBe(true)
  })

  it('formats counts and treats user text as literal content', () => {
    expect(wallpaperCount(2)).toBe('2 张')
    locale.value = 'en'
    expect(wallpaperCount(0)).toBe('0 wallpapers')
    expect(wallpaperCount(1)).toBe('1 wallpaper')
    expect(t('deletePrompt', { name: '春溪 {name} $&' })).toContain('春溪 {name} $&')
  })
})
