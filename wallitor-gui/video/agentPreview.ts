import { htmlSurface } from './html'
import demoSnapshots from './demoSnapshots.json'
import type { WallpaperParams } from '@/ts/personalization'

interface Payload {
  source: string
  project: boolean
  params: WallpaperParams
}

// Only included in the offline preview bundle. The headless parent page has
// no Tauri bridge, file URL, network access, or shared browser profile.
export async function mount({ source, project, params }: Payload) {
  const bytes = Uint8Array.from(atob(source), (char) => char.charCodeAt(0))
  const surface = htmlSurface(bytes.buffer, 0, params, project ? 'project/index.html' : '')
  await surface.prepare()
  // This bundle never opens a Tauri session. Only Rust's static fixtures
  // are available to an offline authoring preview.
  surface.deliver(demoSnapshots)
  surface.show()
}
