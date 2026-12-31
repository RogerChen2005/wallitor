import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import schema from '../../skills/wallitor/schema.json'

const keys = new Set(schema.channels.map(({ key }) => key))
export const channelList = schema.channels
  .map(({ key, periodMs }) => key + ':' + periodMs)
  .join(',')
export type Metrics = { reason: string; target: number; actual: number | null }

export type Snapshots = Record<string, { status: string; value: unknown }>
interface Batch {
  snapshots: Snapshots
  nextMs: number
}
type Deliver = (snapshots: Batch['snapshots'] | null) => void
export interface HtmlDocument {
  data: ArrayBuffer
  api: Pick<WallpaperApi, 'desktop' | 'start' | 'refresh' | 'close'> &
    Partial<Pick<WallpaperApi, 'demand'>>
}

// The same native read both registers the exact bytes and returns them.
// Session IDs and host commands never enter the wallpaper document.
export async function readHtml(id: string, expectedEntry: string): Promise<HtmlDocument> {
  const session = crypto.randomUUID()
  const data = await invoke<ArrayBuffer>('get_media', { id, expectedEntry, session })
  return { data, api: new WallpaperApi(session) }
}

// One reader per committed HTML document, never a global event broadcast.
// The sandbox can express interest only. Rust enforces grants and pacing.
export class WallpaperApi {
  readonly desktop = getCurrentWindow().label !== 'main'
  private generation = 0
  private closed = false
  private paused = false
  private reading = false
  private replacing = false
  private timer?: ReturnType<typeof setTimeout>
  private unlisten?: UnlistenFn
  private deliver?: Deliver
  private watch = new Set<string>()
  private once = new Set<string>()
  private changed = false
  private active = false
  private needsRefresh = true
  private metrics?: () => Metrics

  constructor(private readonly session: string) {}

  async start(
    deliver: Deliver,
    paused: boolean,
    replace?: () => Promise<void>,
    metrics?: () => Metrics
  ) {
    if (this.closed || this.deliver) return
    this.deliver = deliver
    this.paused = paused
    this.metrics = metrics
    // Install the invalidation listener before the first protected sample.
    try {
      const unlisten = await listen<string>(
        'wallitor-permissions',
        ({ payload }) => {
          if (payload !== this.session || this.closed) return
          void this.invalidate(replace)
        },
        { target: getCurrentWindow().label }
      )
      if (this.closed) return unlisten()
      this.unlisten = unlisten
      this.refresh()
    } catch {
      this.close()
    }
  }

  demand(watch: unknown, once: unknown) {
    if (this.closed) return
    const valid = (list: unknown): list is string[] =>
      Array.isArray(list) && list.length <= keys.size && list.every((key) => keys.has(key))
    if (!valid(watch) || !valid(once)) return
    const next = new Set(watch)
    const same = next.size === this.watch.size && [...next].every((key) => this.watch.has(key))
    this.watch = next
    for (const key of next) this.once.delete(key)
    const before = this.once.size
    for (const key of once) if (!next.has(key)) this.once.add(key)
    if (same && before === this.once.size) return
    this.changed = true
    clearTimeout(this.timer)
    if (this.unlisten && !this.reading) void this.poll(false)
  }

  private async invalidate(replace?: () => Promise<void>) {
    // While a fresh document is being built no snapshots may reach it.
    // A second change during this interval is covered by the full refresh.
    if (this.replacing) return
    this.replacing = true
    if (replace) {
      this.watch.clear()
      this.once.clear()
    }
    ++this.generation
    clearTimeout(this.timer)
    this.deliver?.(null)
    try {
      if (replace) await replace()
    } catch {
      this.close()
    } finally {
      this.replacing = false
      this.refresh()
    }
  }

  refresh(paused = this.paused) {
    if (this.closed) return
    this.needsRefresh = true
    this.paused = paused
    clearTimeout(this.timer)
    this.generation++
    if (this.unlisten && !this.reading) void this.poll(true)
  }

  private async poll(refresh: boolean) {
    if (this.closed || this.replacing) return
    if (!this.watch.size && !this.once.size && !this.active) return
    refresh ||= this.needsRefresh
    this.needsRefresh = false
    const generation = this.generation
    this.reading = true
    this.changed = false
    const watch = [...this.watch]
    const once = [...this.once]
    this.active = watch.length > 0 || once.length > 0
    let delay = 0
    let retry = false
    try {
      const batch = await invoke<Batch>('wallpaper_api_snapshot', {
        session: this.session,
        paused: this.paused,
        refresh,
        watch,
        once,
        ...(this.metrics && [...watch, ...once].some((key) => key.startsWith('playback.'))
          ? { metrics: this.metrics() }
          : {})
      })
      if (generation !== this.generation) return
      const snapshots: Snapshots = {}
      for (const [key, sample] of Object.entries(batch.snapshots)) {
        if (this.watch.has(key) || this.once.has(key)) snapshots[key] = sample
      }
      for (const key of once) {
        if (snapshots[key]?.status !== 'pending') this.once.delete(key)
      }
      this.active = watch.length > 0 || this.once.size > 0
      if (Object.keys(snapshots).length) this.deliver?.(snapshots)
      if (Number.isFinite(batch.nextMs) && batch.nextMs > 0) delay = Math.max(16, batch.nextMs)
    } catch {
      if (generation === this.generation) {
        this.deliver?.(null)
        for (const key of once) this.once.delete(key)
      }
      this.needsRefresh = true
      delay = 1000
      retry = true
    } finally {
      this.reading = false
      if (!this.closed) {
        // Coalesce any intervening pause, option or grant changes into one
        // fresh read, including a final paused batch before going idle.
        if (generation !== this.generation) void this.poll(true)
        else if (this.changed) void this.poll(false)
        else if (!this.paused && delay && (this.watch.size || this.once.size))
          this.timer = setTimeout(() => void this.poll(retry), delay)
      }
    }
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.generation++
    clearTimeout(this.timer)
    this.unlisten?.()
    this.deliver = undefined
    void invoke('wallpaper_api_close', { session: this.session }).catch(() => {})
  }
}
