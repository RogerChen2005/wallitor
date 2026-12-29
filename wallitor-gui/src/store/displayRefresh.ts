// Keep the regular poll as a fallback for missed broadcasts and sleeping
// webviews. A native notification also catches short sleeps and same-layout
// reconnects. Let the display driver settle, then refit exactly once more.
export function createDisplayRefresh(check: (force: boolean) => Promise<boolean>) {
  let lastCheck = Date.now()
  let running = false
  let lost = false
  let lastRecovery = -Infinity
  let pending = false
  let disposed = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let settle: ReturnType<typeof setTimeout> | undefined

  function schedule(delay: number) {
    clearTimeout(retry)
    retry = setTimeout(() => void refresh(), delay)
  }

  function recheck() {
    clearTimeout(settle)
    settle = setTimeout(() => {
      pending = true
      void refresh()
    }, 5000)
  }

  function notify() {
    if (disposed) return
    pending = true
    schedule(250)
    recheck()
  }

  function playerLost() {
    if (disposed) return
    // Fall back to the normal poll if a fresh player immediately exits again.
    if (Date.now() - lastRecovery < 5000) return
    lost = true
    schedule(500)
  }

  async function refresh() {
    if (disposed) return false
    const now = Date.now()
    if (now - lastCheck > 30_000) {
      pending = true
      recheck()
    }
    lastCheck = now
    // The 10s poll continues during a slow load. Count it as awake time even
    // if another scan owns the players, so a media timeout cannot mimic sleep.
    if (running) return false
    clearTimeout(retry)
    const force = pending
    const recovering = lost
    lost = false
    pending = false
    running = true
    try {
      // A busy player can defer a refit but must not consume the notification.
      const checked = await check(force)
      if (checked && recovering) lastRecovery = now
      if (!checked && force) pending = true
      if (!checked && recovering) lost = true
      return checked
    } finally {
      running = false
      if ((pending || lost) && !disposed) schedule(250)
    }
  }

  function dispose() {
    disposed = true
    clearTimeout(retry)
    clearTimeout(settle)
  }
  return { refresh, notify, playerLost, dispose }
}
