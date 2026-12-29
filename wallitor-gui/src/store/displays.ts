import { t, locale, LocalizedError } from '@/i18n'
import { computed, ref, shallowReactive, shallowRef } from 'vue'
import { emitTo } from '@tauri-apps/api/event'
import type { Cell } from '@/ts/types'
import {
  AUTO_PAUSE,
  type Display,
  type PausePolicy,
  type PauseUpdate,
  type PauseState
} from '@/ts/playback'
import { closePlayer, playerLabel, reposition, switchWallpaper } from './player'

export function isGroup(id: string) {
  return id === 'all' || id === 'span'
}

export function createDesktop(policy: () => PausePolicy, hasGroupQueues: () => boolean) {
  const displays = ref<Display[]>([])
  const active = shallowReactive(new Map<string, Cell>())
  const requests = new Map<string, string>()
  const pending = new Map<string, { reply: string; state: PauseState | null }>()
  const pauses = shallowReactive(new Map<string, PauseState>())
  const owners = new Map<string, symbol>()
  const targetId = ref('')
  const displayError = shallowRef<unknown>('')
  const mirror = shallowRef<Cell>()
  // Session-only assignments outlive a player destroyed by unplugging a screen.
  // Never infer a match from monitor order or resolution.
  const assigned = shallowReactive(new Map<string, Cell>())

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

  async function setPolicy(value: PausePolicy) {
    const results = await Promise.allSettled(
      [...active.keys()].map((id) => emitTo(playerLabel(id), AUTO_PAUSE, value))
    )
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
  }

  async function show(id: string, cell: Cell) {
    const owner = owners.get(id) ?? Symbol()
    owners.set(id, owner)
    try {
      await switchWallpaper(
        id,
        cell,
        policy(),
        () => {
          // A late destruction event must not remove a newly recreated player.
          if (owners.get(id) !== owner) return
          clear(id)
        },
        (reply) => pending.set(id, { reply, state: null })
      )
      const next = pending.get(id)
      if (owners.get(id) !== owner || !next) throw new Error(t('playerClosed'))
      active.set(id, cell)
      requests.set(id, next.reply)
      if (next.state) pauses.set(id, next.state)
      else pauses.delete(id)
    } finally {
      pending.delete(id)
    }
  }

  async function close(id: string) {
    if (!active.has(id)) return
    await closePlayer(id)
    clear(id)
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
    return display.primary ? cell : { ...cell, config: { ...cell.config, option: { mute: true } } }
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
      for (const key of [...active.keys()]) await close(key)
      assigned.clear()
      mirror.value = undefined
    } else {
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
    if (
      !force &&
      !missing &&
      !displayError.value &&
      JSON.stringify(next) === JSON.stringify(displays.value)
    )
      return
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
        if (await reposition(id, cell.config.option.mute)) {
          if (active.has(id)) active.set(id, cell)
          return
        }
        clear(id)
      }
      await show(id, cell)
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
    apply,
    applyQueued,
    stop,
    update
  }
}
