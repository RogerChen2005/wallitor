import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

export type Snapshots = Record<string, { status: string; value: unknown }>
interface Batch {
  snapshots: Snapshots
  nextMs: number
}
type Deliver = (snapshots: Batch['snapshots'] | null) => void
export interface HtmlDocument {
  data: ArrayBuffer
  api: Pick<WallpaperApi, 'desktop' | 'start' | 'refresh' | 'close'>
}

// The same native read both registers the exact bytes and returns them.
// Session IDs and host commands never enter the wallpaper document.
export async function readHtml(id: string, expectedEntry: string): Promise<HtmlDocument> {
  const session = crypto.randomUUID()
  const data = await invoke<ArrayBuffer>('get_media', { id, expectedEntry, session })
  return { data, api: new WallpaperApi(session) }
}

// One reader per committed HTML document, never a global event broadcast.
// Rust owns the feed and its pacing. No renderer subscription can start it.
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

  constructor(private readonly session: string) {}

  async start(deliver: Deliver, paused: boolean, replace?: () => Promise<void>) {
    if (this.closed || this.deliver) return
    this.deliver = deliver
    this.paused = paused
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

  private async invalidate(replace?: () => Promise<void>) {
    // While a fresh document is being built no snapshots may reach it.
    // A second change during this interval is covered by the full refresh.
    if (this.replacing) return
    this.replacing = true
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
    this.paused = paused
    clearTimeout(this.timer)
    this.generation++
    if (this.unlisten && !this.reading) void this.poll(true)
  }

  private async poll(refresh: boolean) {
    if (this.closed || this.replacing) return
    const generation = this.generation
    this.reading = true
    let delay = 1000
    let retry = false
    try {
      const batch = await invoke<Batch>('wallpaper_api_snapshot', {
        session: this.session,
        paused: this.paused,
        refresh
      })
      if (generation !== this.generation) return
      if (Object.keys(batch.snapshots).length) this.deliver?.(batch.snapshots)
      if (Number.isFinite(batch.nextMs)) delay = Math.max(16, batch.nextMs)
    } catch {
      if (generation === this.generation) this.deliver?.(null)
      retry = true
    } finally {
      this.reading = false
      if (!this.closed) {
        // Coalesce any intervening pause, option or grant changes into one
        // fresh read, including a final paused batch before going idle.
        if (generation !== this.generation) void this.poll(true)
        else if (!this.paused) this.timer = setTimeout(() => void this.poll(retry), delay)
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
