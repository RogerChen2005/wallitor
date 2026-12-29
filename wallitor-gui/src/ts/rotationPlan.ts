import type { RotationQueue } from './types'

const day = 24 * 60
const format = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':')

function parse(time: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
}

// Give newly added items distinct starts without changing any saved times.
// On the first switch to a schedule, distribute the entries across the day.
export function completeTimes(ids: string[], saved: RotationQueue['times'] = {}) {
  if (ids.length > day) return
  const times = new Map<string, string>()
  const used = new Set<number>()
  for (const id of ids) {
    if (!Object.hasOwn(saved, id)) continue
    const minutes = parse(saved[id])
    if (!Number.isFinite(minutes) || used.has(minutes)) return
    used.add(minutes)
    times.set(id, saved[id])
  }
  for (const [index, id] of ids.entries()) {
    if (times.has(id)) continue
    let minutes = Math.floor((index * day) / ids.length)
    while (used.has(minutes)) minutes = (minutes + 1) % day
    used.add(minutes)
    times.set(id, format(minutes))
  }
  return Object.fromEntries(times)
}

export function timeOrder(queue: RotationQueue) {
  const times = queue.times
  return times ? [...queue.ids].sort((a, b) => parse(times[a]) - parse(times[b])) : queue.ids
}

// Rebuild local dates at boundaries and on wake. Adding 24 hours would
// shift a slot on the days when daylight saving time changes.
export function localPlan(queue: RotationQueue, now = Date.now()) {
  const { times } = queue
  if (!times || !queue.ids.length) return
  const today = new Date(now)
  let nextAt = Infinity
  let start = -Infinity
  let active = ''
  for (const id of queue.ids) {
    const minutes = parse(times[id])
    if (!Number.isFinite(minutes)) return
    const stamp = (offset: number) =>
      new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() + offset,
        0,
        minutes
      ).getTime()
    const at = stamp(0)
    const previous = at <= now ? at : stamp(-1)
    if (previous > start) {
      start = previous
      active = id
    }
    nextAt = Math.min(nextAt, at > now ? at : stamp(1))
  }
  return { active, nextAt }
}

// Select without replacement for this attempt, so a bad entry is skipped
// once and the currently playing wallpaper is never drawn a second time.
export function candidates(queue: RotationQueue, current: string, scheduled = false) {
  const ids = queue.mode === 'schedule' ? timeOrder(queue) : queue.ids
  if (queue.mode === 'shuffle') {
    const rest = ids.filter((id) => id !== current)
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[rest[i], rest[j]] = [rest[j], rest[i]]
    }
    return rest
  }
  if (queue.mode === 'schedule' && scheduled) {
    const active = localPlan(queue)?.active
    if (!active) return []
    // Fall back to the preceding slot if an asset was removed or cannot play.
    const i = ids.indexOf(active) + 1
    return [...ids.slice(i), ...ids.slice(0, i)].reverse()
  }
  const i = ids.indexOf(current) + 1
  return [...ids.slice(i), ...ids.slice(0, i)].filter((id) => id !== current)
}
