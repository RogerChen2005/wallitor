import { t, locale, LocalizedError } from '@/i18n'
import { computed, ref, shallowReactive, shallowRef } from 'vue'
import { emitTo } from '@tauri-apps/api/event'
import type { Cell, PlaybackLayout, Settings } from '@/ts/types'
import { recordDiagnostic } from '@/ts/diagnostics'
import {
  OPTIONS,
  displayScene,
  wallpaperId,
  type Display,
  type DesktopStatus,
  type DesktopUpdate,
  type PausePolicy,
  type PauseUpdate,
  type PauseState
} from '@/ts/playback'
import {
  closePlayer,
  deliverPolicy,
  pingPlayer,
  PlayerTimeout,
  PlayerUnhealthy,
  playerLabel,
  reposition,
  switchWallpaper
} from './player'

export function isGroup(id: string) {
  return id === 'all' || id === 'span'
}

export function createDesktop(
  policy: () => PausePolicy,
  hasGroupQueues: () => boolean,
  onPlayerLost: () => void,
  backend: () => Settings['desktop_backend'] = () => 'auto'
) {
  const displays = ref<Display[]>([])
  const timeOrigin = Date.now()
  const sceneFor = (id: string) => displayScene(displays.value, id, timeOrigin)
  const active = shallowReactive(new Map<string, Cell>())
  const requests = new Map<string, string>()
  const pending = new Map<
    string,
    { reply: string; state: PauseState | null; host?: DesktopStatus }
  >()
  const hosts = shallowReactive(new Map<string, DesktopStatus>())
  const pauses = shallowReactive(new Map<string, PauseState>())
  const owners = new Map<string, symbol>()
  const targetId = ref('')
  const displayError = shallowRef<unknown>('')
  const mirror = shallowRef<Cell>()
  // Desired assignments outlive a player destroyed by unplugging a screen.
  // Never infer a match from monitor order or resolution.
  const assigned = shallowReactive(new Map<string, Cell>())
  const unresolved = shallowReactive(new Map<string, PlaybackLayout[string]>())
  // Changes made while settings are unreadable take precedence on retry.
  let overrides: Set<string> | undefined = new Set()
  let library = new Map<string, Cell>()
  const closing = new Set<string>()
  const retries = new Map<string, { failures: number; after: number }>()
  let lastProbe = Date.now()

  function snapshot(): PlaybackLayout {
    const entries: [string, Cell][] = mirror.value ? [['all', mirror.value]] : [...assigned]
    const saved = new Map(unresolved)
    for (const [target, cell] of entries) {
      saved.set(target, { id: wallpaperId(cell.path), mute: cell.config.option.mute })
    }
    return Object.fromEntries(saved)
  }

  function withMute(source: Cell, mute: boolean): Cell {
    return {
      ...source,
      config: {
        ...source.config,
        option: { ...source.config.option, mute: source.config.info.media_type === 'html' || mute }
      }
    }
  }

  function latest(cell: Cell) {
    const source = library.get(wallpaperId(cell.path))
    return source ? withMute(source, cell.config.option.mute) : cell
  }

  // A running HTML page keeps its in-memory snapshot. Recreating the player
  // must use the current entry point, properties and options from the library.
  function syncLibrary(items: Cell[]) {
    library = new Map(items.map((item) => [wallpaperId(item.path), item]))
    if (mirror.value) mirror.value = latest(mirror.value)
    for (const [id, cell] of assigned) assigned.set(id, latest(cell))
  }

  function supersede(id: string) {
    overrides?.add(id)
    for (const target of unresolved.keys()) {
      if (target === id || isGroup(id) || isGroup(target)) unresolved.delete(target)
    }
  }

  function seedRestore(settings: Settings) {
    const manual = [...(overrides ?? [])]
    overrides = undefined
    if (settings.restore_wallpapers) {
      const queues = Object.entries(settings.queues).filter(([, queue]) => queue.enabled)
      for (const [target, item] of Object.entries(settings.last_playback)) {
        if (
          manual.some((id) => id === target || isGroup(id) || isGroup(target)) ||
          queues.some(([id, queue]) =>
            id === target ? !queue.ids.includes(item.id) : isGroup(id) || isGroup(target)
          )
        )
          continue
        if (isGroup(target)) unresolved.clear()
        unresolved.set(target, item)
        if (!library.has(item.id)) recordDiagnostic('restore', 'missing')
        if (isGroup(target)) break
      }
    }
    return manual
  }

  // Resolve IDs from the scanned library only. Never load a path from settings.
  function restore() {
    let changed = false
    for (const [target, item] of unresolved) {
      const source = library.get(item.id)
      if (!source) continue
      const cell = withMute(source, item.mute)
      if (target === 'all') mirror.value = cell
      else assigned.set(target, cell)
      unresolved.delete(target)
      changed = true
    }
    return changed
  }

  function updatePause({ displayId, reply, state }: PauseUpdate) {
    const loading = pending.get(displayId)
    if (loading?.reply === reply) loading.state = state
    else if (requests.get(displayId) === reply) {
      if (state) pauses.set(displayId, state)
      else pauses.delete(displayId)
    }
  }

  function updateHost({ displayId, reply, status }: DesktopUpdate) {
    const loading = pending.get(displayId)
    if (loading?.reply === reply) loading.host = status
    else if (requests.get(displayId) === reply) hosts.set(displayId, status)
  }

  function clear(id: string) {
    hosts.delete(id)
    active.delete(id)
    owners.delete(id)
    requests.delete(id)
    pauses.delete(id)
    pending.delete(id)
  }

  const targets = computed(() => {
    const list = displays.value.map((display, i) => ({
      id: display.id,
      label: t('display', { number: i + 1 }) + (display.primary ? ' · ' + t('primary') : ''),
      detail: display.width + ' × ' + display.height
    }))
    if (
      list.length > 1 ||
      hasGroupQueues() ||
      mirror.value ||
      unresolved.size ||
      assigned.size > active.size ||
      active.has('span') ||
      isGroup(targetId.value)
    ) {
      list.push(
        { id: 'all', label: t('mirror'), detail: t('mirrorHint') },
        { id: 'span', label: t('span'), detail: t('spanHint') }
      )
    }
    return list
  })
  const targetLabel = computed(
    () => targets.value.find((t) => t.id === targetId.value)?.label ?? t('chooseScreen')
  )
  function selectTarget(id: string) {
    if (targets.value.some((t) => t.id === id)) targetId.value = id
  }
  function pathFor(id: string): string {
    if (id !== 'all') return active.get(id)?.path ?? ''
    const first = displays.value[0]
    const path = first && active.get(first.id)?.path
    return path && displays.value.every((d) => active.get(d.id)?.path === path) ? path : ''
  }
  const currentPath = computed(() => pathFor(targetId.value))
  const canStop = computed(() =>
    targetId.value === 'all'
      ? active.size > 0 || assigned.size > 0 || !!mirror.value || unresolved.size > 0
      : active.has(targetId.value) || assigned.has(targetId.value) || unresolved.has(targetId.value)
  )
  function isPlaying(cell: Cell) {
    return [...active.values()].some((item) => item.path === cell.path)
  }
  function playingOn(cell: Cell) {
    return targets.value
      .filter((t) => active.get(t.id)?.path === cell.path)
      .map((t) => t.label.split(' · ')[0])
      .join(locale.value === 'en' ? ', ' : '、')
  }

  async function setStyle(source: Cell, option: Cell['config']['option']) {
    const path = source.path
    const filename = source.config.info.entry_point
    const update = (item: Cell) => {
      if (item.path === path && item.config.info.entry_point === filename)
        item.config.option = { ...option, mute: item.config.option.mute }
    }
    if (mirror.value) update(mirror.value)
    assigned.forEach(update)
    await Promise.all(
      [...active].map(async ([id, item]) => {
        if (item.path !== path || item.config.info.entry_point !== filename) return
        update(item)
        await emitTo(playerLabel(id), OPTIONS, { id: wallpaperId(path), filename, option })
      })
    )
  }

  async function setPolicy(value: PausePolicy) {
    const results = await Promise.allSettled(
      [...active.keys()].map((id) => deliverPolicy(id, value))
    )
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
  }

  // The running page remains a snapshot after an Agent edit. Stop private
  // streams for that generation, including when the post-write rescan failed.
  async function revoke(id: string) {
    const failed = new Map<string, Cell>()
    await Promise.all(
      [...active].map(async ([display, item]) => {
        if (wallpaperId(item.path) !== id) return
        const old = item.config.option
        if (
          !old.pointer &&
          old.icon_mode !== 'custom' &&
          !old.sync_displays &&
          old.trail?.kind !== 'custom'
        )
          return
        const option: Cell['config']['option'] = {
          ...old,
          pointer: false,
          icon_mode: old.icon_mode === 'custom' ? 'off' : old.icon_mode,
          sync_displays: false,
          trail: old.trail?.kind === 'custom' ? { ...old.trail, kind: 'off' } : old.trail
        }
        const payload = { id, filename: item.config.info.entry_point, option }
        for (let attempt = 0; attempt < 2; attempt++) {
          if (active.get(display) !== item) return
          try {
            await emitTo(playerLabel(display), OPTIONS, payload)
            item.config.option = option
            return
          } catch {
            recordDiagnostic('player', attempt === 0 ? 'retry' : 'failed')
          }
        }
        failed.set(display, item)
      })
    )
    // Stop one at a time so a failed close cannot roll back another stop.
    let stopped = false
    let unconfirmed = false
    for (const [display, item] of failed) {
      if (active.get(display) !== item) continue
      try {
        await stop(display)
        stopped = true
        recordDiagnostic('player', 'stopped')
      } catch {
        unconfirmed = true
        recordDiagnostic('player', 'failed')
      }
    }
    return { stopped, unconfirmed }
  }

  async function show(id: string, cell: Cell) {
    let owner = Symbol()
    try {
      await switchWallpaper(
        id,
        cell,
        policy(),
        () => {
          // A late destruction event must not remove a newly recreated player.
          if (owners.get(id) !== owner) return
          const unexpected = active.has(id) && !closing.has(id)
          clear(id)
          if (unexpected) {
            recordDiagnostic('player', 'missing')
            onPlayerLost()
          }
        },
        (reply, existing) => {
          // A switch on a live window keeps its destruction listener. A new
          // window using the same label must never inherit the old listener.
          if (existing) owner = owners.get(id) ?? owner
          else clear(id)
          owners.set(id, owner)
          pending.set(id, { reply, state: null })
        },
        backend(),
        sceneFor(id)
      )
      const next = pending.get(id)
      if (owners.get(id) !== owner || !next) throw new Error(t('playerClosed'))
      active.set(id, cell)
      requests.set(id, next.reply)
      if (next.host) hosts.set(id, next.host)
      if (next.state) pauses.set(id, next.state)
      else pauses.delete(id)
    } finally {
      if (!active.has(id) && owners.get(id) === owner) owners.delete(id)
      pending.delete(id)
    }
  }

  async function close(id: string) {
    if (!active.has(id)) return
    closing.add(id)
    try {
      await closePlayer(id)
      clear(id)
    } finally {
      closing.delete(id)
    }
  }

  function leaveMirror() {
    if (!mirror.value) return
    mirror.value = undefined
    for (const [id, cell] of active) assigned.set(id, latest(cell))
  }

  function forget(path: string) {
    const key = wallpaperId(path)
    for (const [id, item] of unresolved) if (item.id === key) unresolved.delete(id)
    for (const [id, cell] of assigned) if (cell.path === path) assigned.delete(id)
    if (mirror.value?.path === path) mirror.value = undefined
  }

  function copyFor(display: Display, cell: Cell): Cell {
    // Avoid multiple audio tracks when showing the same video on several screens.
    return display.primary ? cell : withMute(cell, true)
  }

  // Delay changes to the desired layout until every switch and close succeeds.
  // Keep the actual acknowledged media in active even if rollback itself fails.
  async function changePlayers(change: () => Promise<void>) {
    const before = new Map(active)
    try {
      await change()
    } catch (error) {
      const removed = await Promise.allSettled(
        [...active.keys()].filter((id) => !before.has(id)).map(close)
      )
      const restored = await Promise.allSettled(
        [...before]
          .filter(([id, prior]) => active.get(id) !== prior)
          .map(([id, prior]) => show(id, latest(prior)))
      )
      if ([...removed, ...restored].some((r) => r.status === 'rejected')) {
        const failure = new LocalizedError('restoreFailed')
        displayError.value = failure
        onPlayerLost()
        throw failure
      }
      throw error
    }
  }

  async function apply(id: string, cell: Cell) {
    if (!displays.value.length || (!isGroup(id) && !displays.value.some((d) => d.id === id)))
      throw new Error(t('displayUnavailable'))
    await changePlayers(async () => {
      if (id === 'all') {
        const results = await Promise.allSettled(
          displays.value.map((d) => show(d.id, copyFor(d, cell)))
        )
        const failed = results.find((r) => r.status === 'rejected')
        if (failed) throw failed.reason
      } else await show(id, cell)
      // Keep the old layout until the replacement is visible.
      if (id === 'span') {
        for (const key of [...active.keys()]) if (key !== 'span') await close(key)
      } else await close('span')
    })
    supersede(id)
    if (isGroup(id)) {
      assigned.clear()
      mirror.value = id === 'all' ? latest(cell) : undefined
    } else {
      leaveMirror()
      assigned.delete('span')
    }
    if (id !== 'all') assigned.set(id, latest(cell))
    if (isGroup(id)) retries.clear()
    else retries.delete(id)
  }

  async function applyQueued(id: string, cell: Cell) {
    // Resuming an existing mirror must not restart its video playback.
    if (id === 'all' && mirror.value?.path === cell.path && pathFor(id) === cell.path) return
    await apply(id, cell)
  }

  async function stop(id: string) {
    await changePlayers(async () => {
      if (id === 'all') {
        for (const key of [...active.keys()]) await close(key)
      } else await close(id)
    })
    supersede(id)
    if (id === 'all') {
      retries.clear()
      assigned.clear()
      mirror.value = undefined
    } else {
      retries.delete(id)
      leaveMirror()
      assigned.delete(id)
    }
  }

  async function update(next: Display[], force = false) {
    if (!next.length) throw new LocalizedError('noDisplays')
    const connected = (id: string) => id === 'span' || next.some((d) => d.id === id)
    const shared = mirror.value
    const expected = shared
      ? new Map(next.map((d) => [d.id, copyFor(d, shared)]))
      : new Map([...assigned].filter(([id]) => connected(id)))
    const mismatch =
      expected.size !== active.size ||
      [...expected].some(([id, cell]) => active.get(id)?.path !== cell.path)
    const changed = JSON.stringify(next) !== JSON.stringify(displays.value)
    const probe =
      !force &&
      !changed &&
      !mismatch &&
      !displayError.value &&
      active.size > 0 &&
      Date.now() - lastProbe >= 60_000
    if (!force && !changed && !mismatch && !displayError.value && !probe) return
    if (force || changed || probe) lastProbe = Date.now()
    if (changed) recordDiagnostic('displays', 'changed')
    if (changed || force) retries.clear()
    displays.value = next
    if (!isGroup(targetId.value) && !next.some((d) => d.id === targetId.value))
      targetId.value = (next.find((d) => d.primary) ?? next[0]).id

    async function refit(id: string) {
      const cell = expected.get(id)
      if (!cell) return close(id)
      // A reposition only changes geometry and mute. A wrong file left by a
      // failed rollback requires a real switch before we report it as playing.
      if (active.get(id)?.path === cell.path) {
        try {
          if (probe) return await pingPlayer(id)
          if (await reposition(id, cell.config.option.mute, backend(), sceneFor(id))) {
            // Refitting does not load the newly published source.
            const playing = active.get(id)
            if (playing) active.set(id, withMute(playing, cell.config.option.mute))
            return
          }
          clear(id)
        } catch (error) {
          // A live player can legitimately fail to find Explorer during a
          // restart. Replace only unresponsive players and failed media.
          if (!(error instanceof PlayerTimeout || error instanceof PlayerUnhealthy)) throw error
          recordDiagnostic('player', error instanceof PlayerTimeout ? 'timeout' : 'failed')
          await close(id)
        }
      }
      const prior = retries.get(id)
      if (prior && Date.now() < prior.after)
        throw displayError.value || new LocalizedError('restoreFailed')
      try {
        await show(id, cell)
        retries.delete(id)
        recordDiagnostic('player', 'ok')
      } catch (error) {
        const failures = (prior?.failures ?? 0) + 1
        // Allow the first retry immediately, then bound repeated loads of a
        // broken or unavailable media file to at most one every five minutes.
        const delay = failures === 1 ? 0 : Math.min(300_000, 15_000 * 2 ** (failures - 2))
        retries.set(id, { failures, after: Date.now() + delay })
        recordDiagnostic('player', 'failed')
        throw error
      }
    }

    // Fit independent displays concurrently. Only the new audible mirror
    // depends on the former primary being muted or closed successfully.
    const ids = new Set([...active.keys(), ...expected.keys()])
    const previousSpeaker =
      shared &&
      [...active].find(
        ([id, cell]) => !cell.config.option.mute && expected.get(id)?.config.option.mute !== false
      )?.[0]
    const silenced = previousSpeaker ? refit(previousSpeaker) : undefined
    const results = await Promise.allSettled(
      [...ids].map(async (id) => {
        if (id === previousSpeaker) return silenced
        if (silenced && expected.get(id)?.config.option.mute === false) await silenced
        await refit(id)
      })
    )
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
    displayError.value = ''
  }

  return {
    displays,
    snapshot,
    seedRestore,
    restore,
    syncLibrary,
    discardPending: () => unresolved.clear(),
    hasPlayers: computed(() => active.size > 0),
    hasVideo: computed(() =>
      [...active.values()].some((cell) => cell.config.info.media_type !== 'html')
    ),
    updatePause,
    forget,
    pauseFor: (id: string) => pauses.get(id),
    updateHost,
    hostFor: (id: string) => hosts.get(id),
    inspectHosts: () =>
      Promise.allSettled(
        [...active.keys()].map((id) => emitTo(playerLabel(id), 'wallitor:inspect-host'))
      ),
    activeFor: (id: string) => active.get(id),
    targets,
    targetId,
    targetLabel,
    displayError,
    selectTarget,
    pathFor,
    currentPath,
    canStop,
    isPlaying,
    playingOn,
    setPolicy,
    setStyle,
    revoke,
    apply,
    applyQueued,
    stop,
    update
  }
}
