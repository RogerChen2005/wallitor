import { t, locale, LocalizedError } from '@/i18n'
import { computed, ref, shallowReactive, shallowRef } from 'vue'
import { emitTo } from '@tauri-apps/api/event'
import type { Cell } from '@/ts/types'
import { AUTO_PAUSE, type Display, type PausePolicy } from '@/ts/playback'
import { closePlayer, playerLabel, reposition, switchWallpaper } from './player'

export function isGroup(id: string) {
  return id === 'all' || id === 'span'
}

export function createDesktop(policy: () => PausePolicy, hasGroupQueues: () => boolean) {
  const displays = ref<Display[]>([])
  const active = shallowReactive(new Map<string, Cell>())
  const owners = new Map<string, symbol>()
  const targetId = ref('')
  const displayError = shallowRef<unknown>('')
  let mirror: Cell | undefined

  const targets = computed(() => {
    const list = displays.value.map((display, i) => ({
      id: display.id,
      label: t('display', { number: i + 1 }) + (display.primary ? ' · ' + t('primary') : ''),
      detail: display.width + ' × ' + display.height
    }))
    if (
      list.length > 1 ||
      hasGroupQueues() ||
      mirror ||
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
    targetId.value === 'all' ? active.size > 0 : active.has(targetId.value)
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
    await switchWallpaper(id, cell, policy(), () => {
      // A late destruction event must not remove a newly recreated player.
      if (owners.get(id) !== owner) return
      active.delete(id)
      owners.delete(id)
    })
    if (owners.get(id) !== owner) throw new Error(t('playerClosed'))
    active.set(id, cell)
  }

  async function close(id: string) {
    if (!active.has(id)) return
    await closePlayer(id)
    active.delete(id)
    owners.delete(id)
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
    mirror = id === 'all' ? cell : undefined
  }

  async function applyQueued(id: string, cell: Cell) {
    // Resuming an existing mirror must not restart its video playback.
    if (
      id === 'all' &&
      mirror?.path === cell.path &&
      mirror.config.option.mute === cell.config.option.mute &&
      pathFor(id) === cell.path
    )
      return
    await apply(id, cell)
  }

  async function stop(id: string) {
    if (id === 'all') {
      for (const key of [...active.keys()]) await close(key)
    } else await close(id)
    mirror = undefined
  }

  async function update(next: Display[]) {
    if (!next.length) throw new LocalizedError('noDisplays')
    if (!displayError.value && JSON.stringify(next) === JSON.stringify(displays.value)) return
    const previous = displays.value
    displays.value = next
    if (!isGroup(targetId.value) && !next.some((d) => d.id === targetId.value))
      targetId.value = (next.find((d) => d.primary) ?? next[0]).id
    for (const key of [...active.keys()]) {
      if (key !== 'span' && !next.some((d) => d.id === key)) await close(key)
    }
    for (const key of active.keys()) await reposition(key)
    if (mirror) {
      for (const display of next) {
        const old = previous.find((d) => d.id === display.id)
        const expected = copyFor(display, mirror)
        if (
          !active.has(display.id) ||
          old?.primary !== display.primary ||
          active.get(display.id)?.config.option.mute !== expected.config.option.mute
        )
          await show(display.id, expected)
      }
    }
    displayError.value = ''
  }

  return {
    displays,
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
