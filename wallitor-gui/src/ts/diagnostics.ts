import type { useWallpaperStore } from '@/store'

type Area =
  'settings' | 'library' | 'displays' | 'restore' | 'player' | 'queue' | 'update' | 'playback'
type Result = 'ok' | 'failed' | 'missing' | 'stopped' | 'changed' | 'timeout' | 'retry' | 'deferred'

// Only collect bounded, structured events for this run. Native errors may carry
// paths and window titles, so the recorder deliberately accepts no free text.
const events: { at: string; area: Area; result: Result }[] = []
export function recordDiagnostic(area: Area, result: Result) {
  if (events.length >= 120) events.shift()
  events.push({ at: new Date().toISOString(), area, result })
}

export function diagnosticReport(store: ReturnType<typeof useWallpaperStore>) {
  const { settings } = store
  const span = !!store.activeFor('span')
  return {
    generatedAt: new Date().toISOString(),
    preferences: {
      loaded: store.settingsReady,
      restore: settings.restore_wallpapers,
      autoUpdateCheck: settings.check_updates,
      pauseMaximized: settings.auto_pause,
      pauseFullscreen: settings.pause_fullscreen,
      pauseBattery: settings.pause_battery,
      exceptions: settings.pause_exceptions.length,
      supportsExceptions: store.supportsExceptions,
      fps: settings.fps_limit,
      desktopBackend: settings.desktop_backend ?? 'auto'
    },
    librarySize: store.wpList.length,
    activeQueues: Object.values(settings.queues).filter((queue) => queue.enabled).length,
    manualPause: store.paused,
    muted: store.muted,
    span,
    displays: store.displays.map(({ id, width, height, primary }) => {
      const target = span ? 'span' : id
      const media = store.activeFor(target)?.config.info.media_type
      const host = store.hostFor(target)
      return {
        width,
        height,
        primary,
        media: media ?? null,
        paused: !!store.pauseFor(target),
        host: host && {
          backend: host.backend,
          attached: host.attached,
          possibleOcclusion: host.possibleOcclusion
        }
      }
    }),
    events: events.slice()
  }
}
