import { describe, expect, it } from 'vitest'
import { normalizeUiFont, uiFontStack } from '@/ts/uiFont'

describe('interface fonts', () => {
  it.each([undefined, 12, null, {}, '', '@宋体', 'Font\nName', 'x'.repeat(129), '😀'.repeat(65)])(
    'uses a system fallback for an invalid name (%s)',
    (name) => {
      expect(normalizeUiFont(name)).toBe('')
    }
  )

  it('preserves multilingual names and quotes a family as one CSS string', () => {
    expect(uiFontStack('  思源黑体 SC  ')).toBe('"思源黑体 SC", var(--system-ui-font)')
    expect(uiFontStack('Sans, "Alt" \\ Normal')).toBe(
      '"Sans, \\"Alt\\" \\\\ Normal", var(--system-ui-font)'
    )
    expect(uiFontStack('')).toBe('var(--system-ui-font)')
  })
})
