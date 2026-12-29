import { t, locale, LocalizedError } from '@/i18n'
import { computed, ref, shallowReactive, shallowRef } from 'vue'
import { emitTo } from '@tauri-apps/api/event'
import type { Cell, PlaybackLayout, Settings } from '@/ts/types'
import { recordDiagnostic } from '@/ts/diagnostics'
import {
  AUTO_PAUSE,
  OPTIONS,
  wallpaperId,
  type Display,
  type PausePolicy,
  type PauseUpdate,
  type PauseState
} from '@/ts/playback'
import {
  closePlayer,
  pingPlayer,
  PlayerTimeout,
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
  onPlayerLost: () => void
) {
  const displays = ref<Display[]>([])
  const active = shallowReactive(new Map<string, Cell>())
  const requests = new Map<string, string>()
  const pending = new Map<string, { reply: string; state: PauseState | null }>()
  const pauses = shallowReactive(new Map<string, PauseState>())
  const owners = new Map<string, symbol>()
  const targetId = ref('')
  const displayError = shallowRef<unknown>('')
  const mirror = shallowRef<Cell>()
  // Desired assignments outlive a player destroyed by unplugging a screen.
  // Never infer a match from monitor order or resolution.
  const assigned = shallowReactive(new Map<string, Cell>())
  const closing = new Set<string>()
  const retries = new Map<string, { failures: number; after: number }>()
  let lastProbe = Date.now()

  function snapshot(): PlaybackLayout {
    const entries: [string, Cell][] = mirror.value ? [['all', mirror.value]] : [...assigned]
    return Object.fromEntries(
      entries.map(([target, cell]) => [
        target,
        {
          id: wallpaperId(cell.path),
          mute: cell.config.option.mute
        }
      ])
    )
  }

  // Resolve IDs from the scanned library only. Never load a path from settings.
  function restore(settings: Settings, library: Cell[]) {
    if (!settings.restore_wallpapers || assigned.size || mirror.value) return false
    const cells = new Map(library.map((cell) => [wallpaperId(cell.path), cell]))
    const queues = Object.entries(settings.queues).filter(([, queue]) => queue.enabled)
    for (const [target, item] of Object.entries(settings.last_playback)) {
      if (
        queues.some(([id, queue]) =>
          id === target ? !queue.ids.includes(item.id) : isGroup(id) || isGroup(target)
        )
      )
        continue
      const source = cells.get(item.id)
      if (!source) {
        recordDiagnostic('restore', 'missing')
        continue
      }
      const cell = {
        ...source,
        config: {
          ...source.config,
          option: {
            ...source.config.option,
            mute: source.config.info.media_type === 'html' || item.mute
          }
        }
      }
      if (isGroup(target)) assigned.clear()
      if (target === 'all') mirror.value = cell
      else assigned.set(target, cell)
      if (isGroup(target)) break
    }
    return assigned.size > 0 || !!mirror.value
  }

  function updatePause({ displayId, reply, state }: PauseUpdate) {
    const loading = pending.get(displayId)
    if (loading?.reply === reply) loading.state = state
    else if (requests.get(displayId) === reply) {
      if (state) pauses.set(displayId, state)
      else pauses.delete(displayId)
    }
  }

  function clear(id: string) {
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
      ? active.size > 0 || assigned.size > 0 || !!mirror.value
      : active.has(targetId.value) || assigned.has(targetId.value)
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

  async function setStyle(path: string, option: Cell['config']['option'], save = false) {
    const update = (item: Cell) => {
      if (save && item.path === path)
        item.config.option = { ...option, mute: item.config.option.mute }
    }
    if (mirror.value) update(mirror.value)
    assigned.forEach(update)
    await Promise.all(
      [...active].map(async ([id, item]) => {
        if (item.path !== path) return
        update(item)
        await emitTo(playerLabel(id), OPTIONS, { id: wallpaperId(path), option })
      })
    )
  }

  async function setPolicy(value: PausePolicy) {
    const results = await Promise.allSettled(
      [...active.keys()].map((id) => emitTo(playerLabel(id), AUTO_PAUSE, value))
    )
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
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
        }
      )
      const next = pending.get(id)
      if (owners.get(id) !== owner || !next) throw new Error(t('playerClosed'))
      active.set(id, cell)
      requests.set(id, next.reply)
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
    for (const [id, cell] of active) assigned.set(id, cell)
  }

  function forget(path: string) {
    for (const [id, cell] of assigned) if (cell.path === path) assigned.delete(id)
    if (mirror.value?.path === path) mirror.value = undefined
  }

  function copyFor(display: Display, cell: Cell): Cell {
    // Avoid multiple audio tracks when showing the same video on several screens.
    return display.primary
      ? cell
      : { ...cell, config: { ...cell.config, option: { ...cell.config.option, mute: true } } }
  }

  async function showAll(cell: Cell) {
    const before = new Map(active)
    const screens = displays.value
    const results = await Promise.allSettled(screens.map((d) => show(d.id, copyFor(d, cell))))
    const failed = results.find((r) => r.status === 'rejected')
    if (!failed) return
    // If one monitor rejects the new wallpaper, restore the others.
    const rollback = await Promise.allSettled(
      screens.map(async ({ id }, i) => {
        if (results[i].status === 'rejected') return
        const previous = before.get(id)
        if (previous) await show(id, previous)
        else await close(id)
      })
    )
    if (rollback.some((r) => r.status === 'rejected')) throw new Error(t('restoreFailed'))
    throw failed.reason
  }

  async function apply(id: string, cell: Cell) {
    if (!displays.value.length || (!isGroup(id) && !displays.value.some((d) => d.id === id)))
      throw new Error(t('displayUnavailable'))
    if (id === 'all') await showAll(cell)
    else await show(id, cell)
    // Keep the old layout until the replacement is visible.
    if (id === 'span') {
      for (const key of [...active.keys()]) if (key !== 'span') await close(key)
    } else await close('span')
    if (isGroup(id)) {
      assigned.clear()
      mirror.value = id === 'all' ? cell : undefined
    } else {
      leaveMirror()
      assigned.delete('span')
    }
    if (id !== 'all') assigned.set(id, cell)
    if (isGroup(id)) retries.clear()
    else retries.delete(id)
  }

  async function applyQueued(id: string, cell: Cell) {
    // Resuming an existing mirror must not restart its video playback.
    if (
      id === 'all' &&
      mirror.value?.path === cell.path &&
      mirror.value.config.option.mute === cell.config.option.mute &&
      pathFor(id) === cell.path
    )
      return
    await apply(id, cell)
  }

  async function stop(id: string) {
    if (id === 'all') {
      retries.clear()
      for (const key of [...active.keys()]) await close(key)
      assigned.clear()
      mirror.value = undefined
    } else {
      retries.delete(id)
      await close(id)
      leaveMirror()
      assigned.delete(id)
    }
  }

  async function update(next: Display[], force = false) {
    if (!next.length) throw new LocalizedError('noDisplays')
    const connected = (id: string) => id === 'span' || next.some((d) => d.id === id)
    const missing = mirror.value
      ? next.some((d) => !active.has(d.id))
      : [...assigned.keys()].some((id) => connected(id) && !active.has(id))
    const changed = JSON.stringify(next) !== JSON.stringify(displays.value)
    const probe =
      !force &&
      !changed &&
      !displayError.value &&
      active.size > 0 &&
      Date.now() - lastProbe >= 60_000
    if (!force && !changed && !missing && !displayError.value && !probe) return
    if (force || changed || probe) lastProbe = Date.now()
    if (changed) recordDiagnostic('displays', 'changed')
    if (changed || force) retries.clear()
    displays.value = next
    if (!isGroup(targetId.value) && !next.some((d) => d.id === targetId.value))
      targetId.value = (next.find((d) => d.primary) ?? next[0]).id
    const shared = mirror.value
    const expected = shared
      ? new Map(next.map((d) => [d.id, copyFor(d, shared)]))
      : new Map([...assigned].filter(([id]) => connected(id)))

    async function refit(id: string) {
      const cell = expected.get(id)
      if (!cell) return close(id)
      if (active.has(id)) {
        try {
          if (probe) return await pingPlayer(id)
          if (await reposition(id, cell.config.option.mute)) {
            if (active.has(id)) active.set(id, cell)
            return
          }
          clear(id)
        } catch (error) {
          // A live player can legitimately fail to find Explorer during a
          // restart. Only replace a window that stopped acknowledging IPC.
          if (!(error instanceof PlayerTimeout)) throw error
          recordDiagnostic('player', 'timeout')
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
    restore,
    hasPlayers: computed(() => active.size > 0),
    hasVideo: computed(() =>
      [...active.values()].some((cell) => cell.config.info.media_type !== 'html')
    ),
    updatePause,
    forget,
    pauseFor: (id: string) => pauses.get(id),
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
    apply,
    applyQueued,
    stop,
    update
  }
}
