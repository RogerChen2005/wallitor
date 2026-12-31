import { t, errorMessage, LocalizedError } from '@/i18n'
import { computed, onScopeDispose, reactive, ref, type Ref } from 'vue'
import { wallpaperId } from '@/ts/playback'
import type { Cell, RotationQueue, Settings } from '@/ts/types'
import { isGroup } from './displays'
import { recordDiagnostic } from '@/ts/diagnostics'
import { candidates, completeTimes, localPlan } from '@/ts/rotationPlan'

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
  // A deferred first run may need to adopt the current item instead of advancing.
  const awaitingStart = new Set<string>()
  // Track the next wall-clock boundary separately from short battery/busy retries.
  const boundaries = new Map<string, number>()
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

  function clearTimer(id: string) {
    boundaries.delete(id)
    remaining.delete(id)
    clearTimeout(pending.get(id))
    pending.delete(id)
    due.delete(id)
  }

  function cancel(id: string) {
    clearTimer(id)
    awaitingStart.delete(id)
  }

  function schedule(id: string, delay?: number) {
    const config = queues.value[id]
    if (disposed || !config?.enabled || !host.connected(id) || !host.ready()) return cancel(id)
    clearTimer(id)
    const now = Date.now()
    let ms = delay ?? config.interval * 60_000
    if (config.mode === 'schedule') {
      const plan = localPlan(config, now)
      if (!plan) {
        errors.set(id, () => t('badSchedule'))
        return
      }
      boundaries.set(id, plan.nextAt)
      ms = Math.min(delay ?? Infinity, plan.nextAt - now)
    }
    if (paused) {
      // Resume timed queues in the current slot, never replay missed slots.
      remaining.set(id, config.mode === 'schedule' ? 0 : ms)
      return
    }
    due.set(id, now + ms)
    pending.set(
      id,
      setTimeout(() => void tick(id), ms)
    )
  }

  function setPaused(value: boolean) {
    if (value === paused) return
    paused = value
    if (paused) {
      // An enumeration failure has already hidden every target. Freeze before
      // checking connectivity and validate targets when playback can resume.
      const now = Date.now()
      for (const [id, at] of [...due]) {
        const timed = queues.value[id]?.mode === 'schedule'
        clearTimer(id)
        remaining.set(id, timed ? 0 : Math.max(0, at - now))
      }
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
      if (!config.enabled || remaining.has(id) || !host.connected(id)) continue
      if (config.mode === 'schedule') {
        const plan = localPlan(config)
        if (pending.has(id) && boundaries.get(id) === plan?.nextAt) continue
        // The wall clock may have jumped across several slots during sleep.
        const current = plan && cells.value.get(plan.active)?.path === host.pathFor(id)
        schedule(id, current ? undefined : 0)
      } else if (!pending.has(id)) {
        schedule(id, host.pathFor(id) ? undefined : 0)
      }
    }
  }
  onScopeDispose(() => {
    disposed = true
    for (const id of pending.keys()) cancel(id)
    remaining.clear()
    awaitingStart.clear()
  })

  async function playNext(id: string, config: RotationQueue, byTime = false) {
    const path = host.pathFor(id)
    const current = path ? wallpaperId(path) : ''
    let failed = 0
    for (const key of candidates(config, current, byTime)) {
      const cell = cells.value.get(key)
      if (!cell) {
        failed++
        continue
      }
      try {
        // Waking within a slot or arriving at an item already selected by
        // Next should not reset a playing video or its per-screen mute.
        // A delayed start can find independent screens playing the same file.
        // Only the desktop knows whether an actual mirror has been adopted.
        if (key !== current || id === 'all') {
          await host.apply(id, cell)
          recordDiagnostic('queue', 'ok')
        }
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
    if (disposed || !queues.value[id]?.enabled || !host.connected(id)) return cancel(id)
    if (paused) return
    if (host.busy() || queueBusy.value) return schedule(id, 1000)
    queueBusy.value = true
    let retry: number | undefined
    try {
      retry = await applyDue(id, queues.value[id])
    } catch (error) {
      errors.set(id, () => errorMessage(error))
    } finally {
      queueBusy.value = false
      schedule(id, retry)
    }
  }

  async function applyDue(id: string, config: RotationQueue, starting = false) {
    const first = starting || awaitingStart.has(id)
    const current =
      first && config.mode !== 'schedule'
        ? resolve(config.ids).find((item) => item.path === host.pathFor(id))
        : undefined
    // A single display already playing a queue item can just start its countdown.
    if (current && id !== 'all') {
      awaitingStart.delete(id)
      return
    }
    const battery = !paused && host.settings.value.pause_battery && (await host.onBattery())
    if (paused || battery) {
      if (first && config.mode !== 'schedule') awaitingStart.add(id)
      return paused ? 0 : 15_000
    }
    if (disposed || !host.connected(id) || !queues.value[id]?.enabled) return
    awaitingStart.delete(id)
    // Two independent displays can share a path without sharing audio or hotplug state.
    if (current) {
      await host.apply(id, current)
      return
    }
    const boundary = config.mode === 'schedule' ? localPlan(config)?.nextAt : undefined
    await playNext(id, config, true)
    // A slow decode started just before a boundary may finish in the next slot.
    return boundary && boundary <= Date.now() ? 0 : undefined
  }

  function cancelInactive(next: Queues) {
    for (const id of [...pending.keys(), ...remaining.keys()]) if (!next[id]?.enabled) cancel(id)
  }

  // Playback may have completed before a settings write fails.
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
    // A partial library scan is not a deletion. Keep unavailable entries and
    // their times until the user removes them or deletes the wallpaper.
    const prior = new Set(queue.value.ids)
    const ids = [...new Set(value.ids)].filter((key) => prior.has(key) || cells.value.has(key))
    const next = { ...value, ids, enabled: value.enabled && ids.length >= 2 }
    const scheduled = next.mode === 'schedule'
    if (scheduled) {
      const times = completeTimes(ids, value.times)
      if (!times) throw new LocalizedError('badSchedule')
      next.times = times
    } else if (value.times) {
      const { times } = value
      next.times = Object.fromEntries(
        ids.filter((key) => Object.hasOwn(times, key)).map((key) => [key, times[key]])
      )
    }
    const starting = next.enabled && !queue.value.enabled
    let retry: number | undefined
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
      if (starting || (next.enabled && (scheduled || awaitingStart.has(id)))) {
        try {
          retry = await applyDue(id, next, starting)
        } catch (error) {
          errors.set(id, () => errorMessage(error))
          // Failed starts must not take over the other screens' schedules.
          await reconcile(
            starting ? { ...previous, [id]: { ...next, enabled: false } } : previous,
            id
          )
          deadlines?.forEach((at, key) => {
            if (previous[key]?.enabled && !updated[key]?.enabled)
              schedule(key, Math.max(0, at - Date.now()))
          })
          throw error
        }
      }
      cancelInactive(updated)
      schedule(id, retry)
    } finally {
      queueBusy.value = false
    }
  }

  async function advanceQueue(id = host.target.value) {
    check(id)
    if (paused) throw new LocalizedError('manualReason')
    const config = queues.value[id]
    if (!config) throw new LocalizedError('noNext')
    queueBusy.value = true
    try {
      await playNext(id, config)
      awaitingStart.delete(id)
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

  // The store persists the queues and dormant display assignments together
  // after deletion. The in-memory state must change even if that write fails.
  function forget(removed: ReadonlySet<string>) {
    const updated = { ...queues.value }
    let changed = false
    const resync: string[] = []
    for (const [id, config] of Object.entries(updated)) {
      const ids = config.ids.filter((item) => !removed.has(item))
      if (ids.length === config.ids.length) continue
      updated[id] = { ...config, ids, enabled: config.enabled && ids.length >= 2 }
      if (config.times) {
        updated[id].times = Object.fromEntries(
          Object.entries(config.times).filter(([key]) => !removed.has(key))
        )
      }
      if (config.mode === 'schedule' && updated[id].enabled) resync.push(id)
      changed = true
    }
    if (!changed) return false
    host.settings.value.queues = updated
    cancelInactive(updated)
    for (const id of resync) schedule(id, 0)
    return true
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
