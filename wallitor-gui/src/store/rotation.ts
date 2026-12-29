import { t, errorMessage, LocalizedError } from '@/i18n'
import { computed, onScopeDispose, reactive, ref, type Ref } from 'vue'
import { wallpaperId } from '@/ts/playback'
import type { Cell, RotationQueue, Settings } from '@/ts/types'
import { isGroup } from './displays'
import { recordDiagnostic } from '@/ts/diagnostics'

type Queues = Settings['queues']

function removeConflicts(queues: Queues, target: string) {
  const updated = { ...queues }
  for (const [id, other] of Object.entries(queues)) {
    if (other.enabled && (id === target || isGroup(target) || isGroup(id))) {
      updated[id] = { ...other, enabled: false }
    }
  }
  return updated
}

interface RotationHost {
  settings: Ref<Settings>
  library: Ref<Cell[]>
  target: Ref<string>
  connected: (id: string) => boolean
  ready: () => boolean
  busy: () => boolean
  pathFor: (id: string) => string
  apply: (id: string, cell: Cell) => Promise<void>
  persist: (queues: Queues) => Promise<void>
  onBattery: () => Promise<boolean>
}

export function createRotation(host: RotationHost) {
  const pending = new Map<string, ReturnType<typeof setTimeout>>()
  const due = reactive(new Map<string, number>())
  const remaining = new Map<string, number>()
  let paused = false
  const errors = reactive(new Map<string, () => string>())
  const queueBusy = ref(false)
  const cells = computed(
    () => new Map(host.library.value.map((cell) => [wallpaperId(cell.path), cell]))
  )
  const queues = computed(() => host.settings.value.queues)
  const queue = computed<RotationQueue>(
    () => queues.value[host.target.value] ?? { ids: [], interval: 5, enabled: false }
  )
  function resolve(ids: string[]) {
    return ids.flatMap((id) => cells.value.get(id) ?? [])
  }
  const queueItems = computed(() => resolve(queue.value.ids))
  const queueError = computed(() => errors.get(host.target.value)?.() ?? '')
  const queueNextAt = computed(() => due.get(host.target.value) ?? 0)
  const trayTarget = computed(() => {
    const ready = Object.entries(queues.value)
      .filter(
        ([id, config]) => config.enabled && host.connected(id) && resolve(config.ids).length >= 2
      )
      .map(([id]) => id)
    // Prefer the selected queue. A sole running queue is unambiguous even
    // when the library is showing an individual screen of a mirrored layout.
    if (ready.includes(host.target.value)) return host.target.value
    return ready.length === 1 ? ready[0] : ''
  })
  let disposed = false

  function cancel(id: string) {
    remaining.delete(id)
    clearTimeout(pending.get(id))
    pending.delete(id)
    due.delete(id)
  }

  function schedule(id: string, delay?: number) {
    cancel(id)
    const config = queues.value[id]
    if (disposed || !config?.enabled || !host.connected(id) || !host.ready()) return
    const ms = delay ?? config.interval * 60_000
    if (paused) {
      remaining.set(id, ms)
      return
    }
    due.set(id, Date.now() + ms)
    pending.set(
      id,
      setTimeout(() => void tick(id), ms)
    )
  }

  function setPaused(value: boolean) {
    if (value === paused) return
    paused = value
    if (paused) {
      for (const [id, at] of [...due]) schedule(id, Math.max(0, at - Date.now()))
    } else {
      for (const [id, delay] of [...remaining]) schedule(id, delay)
    }
  }

  // Reconcile on startup, library reload and monitor hotplug. Never reset
  // a running countdown simply because the user navigated to another view.
  function sync() {
    for (const id of [...pending.keys(), ...remaining.keys()]) {
      if (!queues.value[id]?.enabled || !host.connected(id)) cancel(id)
    }
    if (!host.ready()) return
    for (const [id, config] of Object.entries(queues.value)) {
      if (!config.enabled || pending.has(id) || remaining.has(id) || !host.connected(id)) continue
      schedule(id, host.pathFor(id) ? undefined : 0)
    }
  }
  onScopeDispose(() => {
    disposed = true
    for (const id of pending.keys()) cancel(id)
    remaining.clear()
  })

  async function playNext(id: string, config: RotationQueue) {
    const list = resolve(config.ids)
    const current = list.findIndex((cell) => cell.path === host.pathFor(id))
    let failed = 0
    for (let offset = 1; offset <= list.length; offset++) {
      const index = (current + offset) % list.length
      if (index === current) continue
      try {
        await host.apply(id, list[index])
        recordDiagnostic('queue', 'ok')
        if (failed)
          errors.set(id, () => t(failed === 1 ? 'skippedOne' : 'skipped', { count: failed }))
        else errors.delete(id)
        return
      } catch {
        failed++
        recordDiagnostic('queue', 'failed')
      }
    }
    throw new LocalizedError(failed ? 'kept' : 'noNext')
  }

  async function tick(id: string) {
    if (host.busy() || queueBusy.value) return schedule(id, 1000)
    queueBusy.value = true
    let retry: number | undefined
    try {
      if (host.settings.value.pause_battery && (await host.onBattery())) {
        // Avoid reading and decoding new media during a battery pause.
        retry = 15_000
      } else {
        await playNext(id, queues.value[id])
      }
    } catch (error) {
      errors.set(id, () => errorMessage(error))
    } finally {
      queueBusy.value = false
      schedule(id, retry)
    }
  }

  function cancelInactive(next: Queues) {
    for (const id of [...pending.keys(), ...remaining.keys()]) if (!next[id]?.enabled) cancel(id)
  }

  // Playback and deletion may have completed before a settings write fails.
  // Don't let a stale timer undo the user's choice in the current session.
  async function reconcile(next: Queues, target: string) {
    try {
      await host.persist(next)
    } catch {
      host.settings.value.queues = next
      errors.set(target, () => t('queueTemporary'))
    }
    cancelInactive(next)
  }

  function check(id: string) {
    if (queueBusy.value || host.busy()) throw new Error(t('busy'))
    if (!host.ready()) throw new Error(t('notReady'))
    if (!id || !host.connected(id)) throw new Error(t('displayUnavailable'))
  }

  async function saveQueue(value: RotationQueue) {
    const id = host.target.value
    check(id)
    if (!Number.isInteger(value.interval) || value.interval < 1 || value.interval > 1440)
      throw new Error(t('badInterval'))
    const ids = [...new Set(value.ids)].filter((key) => cells.value.has(key))
    const next = { ...value, ids, enabled: value.enabled && ids.length >= 2 }
    const starting = next.enabled && !queue.value.enabled
    queueBusy.value = true
    try {
      const previous = queues.value
      // A tick during a pending start sees the temporarily disabled queues.
      // Remember their deadlines, including those that expire before rollback.
      const deadlines = starting ? new Map(due) : undefined
      const base = next.enabled ? removeConflicts(previous, id) : previous
      const updated = { ...base, [id]: next }
      await host.persist(updated)
      errors.delete(id)
      if (starting) {
        const current = resolve(ids).find((item) => item.path === host.pathFor(id))
        try {
          if (!current) await playNext(id, next)
          // Identical paths on independent screens don't imply mirrored audio
          // or hotplug state. Keep the current item when adopting this layout.
          else if (id === 'all') await host.apply(id, current)
        } catch (error) {
          errors.set(id, () => errorMessage(error))
          // Failed starts must not take over the other screens' schedules.
          await reconcile({ ...previous, [id]: { ...next, enabled: false } }, id)
          deadlines?.forEach((at, key) => {
            if (previous[key]?.enabled && !updated[key]?.enabled)
              schedule(key, Math.max(0, at - Date.now()))
          })
          throw error
        }
      }
      cancelInactive(updated)
      schedule(id)
    } finally {
      queueBusy.value = false
    }
  }

  async function advanceQueue(id = host.target.value) {
    check(id)
    const config = queues.value[id]
    if (!config) throw new LocalizedError('noNext')
    queueBusy.value = true
    try {
      await playNext(id, config)
      if (!config.enabled) await stopConflicts(id)
      schedule(id)
    } finally {
      queueBusy.value = false
    }
  }

  // A manual choice supersedes the queue that controls the same screen.
  async function stopConflicts(target: string) {
    const updated = removeConflicts(queues.value, target)
    errors.delete(target)
    if (Object.keys(updated).some((id) => updated[id] !== queues.value[id]))
      await reconcile(updated, target)
  }

  async function forget(key: string) {
    const updated = { ...queues.value }
    let changed = false
    for (const [id, config] of Object.entries(updated)) {
      if (!config.ids.includes(key)) continue
      const ids = config.ids.filter((item) => item !== key)
      updated[id] = { ...config, ids, enabled: config.enabled && ids.length >= 2 }
      changed = true
    }
    if (changed) await reconcile(updated, host.target.value)
  }

  return {
    queue,
    queueItems,
    queueBusy,
    queueError,
    queueNextAt,
    setPaused,
    trayTarget,
    saveQueue,
    advanceQueue,
    sync,
    stopConflicts,
    forget
  }
}
