import { ref } from 'vue'
import type { Language } from '@/ts/types'
import zhCN from './zh-CN'
import en from './en'

const messages = { 'zh-CN': zhCN, en }
export const locale = ref<Language>('zh-CN')
type Key = keyof typeof zhCN
type Params = Record<string, string | number>

export function t(key: Key, params: Params = {}) {
  return messages[locale.value][key].replace(/\{(\w+)\}/g, (match, name) =>
    String(params[name] ?? match)
  )
}

export function wallpaperCount(count: number) {
  return t(count === 1 ? 'one' : 'count', { count })
}

// Keep errors that outlive a view translatable after a language change.
export class LocalizedError extends Error {
  constructor(readonly key: Key) {
    super(t(key))
  }
}

// Rust and the independent player webviews report wallitor:key|optional detail.
// Preserve OS messages, paths and unknown errors verbatim.
export function errorMessage(error: unknown): string {
  if (error instanceof LocalizedError) return t(error.key)
  const raw = error instanceof Error ? error.message : String(error)
  const match = /^wallitor:(\w+)(?:\|([\s\S]*))?$/.exec(raw)
  if (!match || !Object.hasOwn(zhCN, match[1])) return raw
  const message = t(match[1] as Key)
  return match[2] ? message + ' ' + errorMessage(match[2]) : message
}
