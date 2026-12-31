import { h, shallowReactive } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ElMessage, ElMessageBox } from 'element-plus'
import { X } from '@lucide/vue'
import { errorMessage, locale, t } from '@/i18n'
import type { useWallpaperStore } from '@/store'
import type { Cell, wpConfig } from './types'
import { channels } from './apiChannels'
import { whileBusy } from './operations'
import { wallpaperId } from './playback'

type Source = NonNullable<wpConfig['workshop']>
type Release = Source & {
  baseUrl: string
  format: 'html' | 'wallitor'
  title: string
  description: string
  minAppVersion: string
  mediaType: 'html'
  permissions: string[]
  downloadUrl: string
}
type Library = Pick<
  ReturnType<typeof useWallpaperStore>,
  'loadWallpapers' | 'guardedWallpaperUpdate' | 'wpList'
>

export const officialWorkshop = 'https://wallitor.cast1e.top'
export function workshopOrigin(source: Source) {
  return source.base_url ?? officialWorkshop
}

// Mirrors can reuse the same UUIDs. Legacy entries came from the official workshop.
const updates = shallowReactive(new Map<string, string>())
const checks = new Map<string, Promise<Release | null>>()
let generation = 0
function key(source: Source) {
  return workshopOrigin(source) + '/' + source.id + '@' + source.version
}

export function workshopSource() {
  return invoke<string>('workshop_source')
}

export async function saveWorkshopSource(baseUrl: string, current: string) {
  const normalized = await invoke<string>('set_workshop_source', { baseUrl: baseUrl.trim() })
  if (normalized === current) return normalized
  generation++
  checks.clear()
  updates.clear()
  return normalized
}

export function workshopUpdate(cell: Cell) {
  const source = cell.config.workshop
  return source && updates.get(key(source))
}

async function release(
  input: string,
  installed: string | null,
  expectedBaseUrl?: string,
  version?: string
) {
  const result = await invoke<Release | null>('workshop_release', {
    input,
    installed,
    language: locale.value,
    ...(expectedBaseUrl && { expectedBaseUrl }),
    ...(version && { version })
  })
  if (
    result &&
    ((expectedBaseUrl && result.baseUrl !== expectedBaseUrl) ||
      (version && result.version !== version))
  )
    throw new Error(t('workshopMismatch'))
  return result
}

function check(source: Source) {
  const id = key(source)
  const requestId = id + ':' + locale.value
  const pending = checks.get(requestId)
  if (pending) return pending
  const started = generation
  const request = release(source.id, source.version, workshopOrigin(source))
    .then((result) => {
      if (started !== generation) return null
      if (result) updates.set(id, result.version)
      else updates.delete(id)
      return result
    })
    .finally(() => {
      if (started === generation) checks.delete(requestId)
    })
  checks.set(requestId, request)
  return request
}

// Only fetch metadata on startup. Bound concurrency even for a large collection.
export async function checkWorkshopUpdates(cells: Cell[]) {
  const unique = new Map<string, Source>()
  for (const { config } of cells) {
    const source = config.workshop
    if (config.info.media_type === 'html' && source?.id && source.version && source.sha256)
      unique.set(key(source), source)
  }
  if (!unique.size) return
  const started = generation
  const active = await workshopSource().catch(() => null)
  if (!active || started !== generation) return
  const queue = unique.values()
  async function worker() {
    for (const source of queue) {
      if (started !== generation) return
      if (workshopOrigin(source) !== active) continue
      // An offline or unpublished item should not interrupt startup or hide other updates.
      await check(source).catch(() => {})
    }
  }
  await Promise.all([worker(), worker()])
}

function confirmRelease(result: Release, previous?: Source) {
  const names = result.permissions.map((name) => {
    if (!Object.hasOwn(channels, name)) throw new Error(t('workshopIncompatible'))
    return t(channels[name as keyof typeof channels][0])
  })
  const version = previous ? previous.version + ' → ' + result.version : result.version
  // Remote text must never be rendered as HTML. Show the exact permission set before downloading.
  const message = h('div', [
    h('strong', result.title + ' · ' + version),
    h('p', t('workshopSource') + ' · ' + result.baseUrl),
    h('p', t('workshopTrust')),
    h(
      'p',
      names.length
        ? t('workshopAccess', { permissions: names.join(locale.value === 'en' ? ', ' : '、') })
        : t('workshopNoAccess')
    ),
    previous || names.length ? h('p', t(previous ? 'workshopRevoke' : 'workshopDefaults')) : null
  ])
  return ElMessageBox.confirm(message, t(previous ? 'workshopUpdate' : 'workshopImport'), {
    confirmButtonText: previous ? t('startUpdate', { version: result.version }) : t('addLibrary'),
    cancelButtonText: t('cancel'),
    closeIcon: X,
    closeOnClickModal: false
  }).catch(() => false)
}

export async function installFromWorkshop(
  store: Library,
  target: string | Cell,
  active: () => boolean = () => true,
  selected?: { baseUrl: string; expectedVersion: string; version?: string }
) {
  const cell = typeof target === 'string' ? undefined : target
  const source = cell?.config.workshop
  const started = generation
  try {
    if (source && workshopOrigin(source) !== (selected?.baseUrl ?? (await workshopSource())))
      throw new Error(t('workshopSourceChanged'))
    const result =
      typeof target === 'string'
        ? await release(target.trim(), null, selected?.baseUrl, selected?.version)
        : source
          ? await check(source)
          : null
    if (!active() || generation !== started) return false
    if (!result) {
      if (!source) throw new Error(t('workshopInvalid'))
      ElMessage.info(t('latestVersion'))
      return false
    }
    // The detail page can outlive the latest release. Only a history link pins
    // a download. For normal updates, ask to review the new version first.
    if (selected && result.version !== selected.expectedVersion) {
      ElMessage.warning(t('workshopVersionChanged'))
      return false
    }
    if (!(await confirmRelease(result, source)) || !active() || generation !== started) return false
    const localId = cell ? wallpaperId(cell.path) : null
    const write = async () => {
      // Forward the complete reviewed release, including additional Rust metadata.
      const id = await invoke<string>('install_workshop', {
        release: result,
        localId,
        ...(selected?.version && { version: selected.version }),
        language: locale.value
      })
      // After a committed write always return to the guard so it can revoke old player grants.
      try {
        if (
          (await store.loadWallpapers()) &&
          store.wpList.some((item) => wallpaperId(item.path) === id)
        )
          return { id }
      } catch {
        // The release has already been installed.
      }
      return { id, warning: t('workshopRefresh') }
    }
    const saved = await whileBusy(() =>
      localId ? store.guardedWallpaperUpdate(localId, write) : write()
    )
    if (saved.warning) ElMessage.warning(t('workshopRefresh'))
    else
      ElMessage.success(source ? t('workshopInstalled', { version: result.version }) : t('added'))
    return true
  } catch (error) {
    if (active()) ElMessage.error(errorMessage(error))
    return false
  }
}
