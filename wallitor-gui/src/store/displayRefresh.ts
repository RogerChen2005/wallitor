// Keep the regular poll as a fallback for missed broadcasts and sleeping
// webviews. A native notification also catches short sleeps and same-layout
// reconnects. Let the display driver settle, then refit exactly once more.
export function createDisplayRefresh(check: (force: boolean) => Promise<boolean>) {
  let lastCheck = Date.now()
  let running = false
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

  async function refresh() {
    if (disposed || running) return
    const now = Date.now()
    if (now - lastCheck > 30_000) {
      pending = true
      recheck()
    }
    lastCheck = now
    clearTimeout(retry)
    const force = pending
    pending = false
    running = true
    try {
      // A busy player can defer a refit but must not consume the notification.
      const checked = await check(force)
      if (!checked && force) pending = true
    } finally {
      running = false
      if (pending && !disposed) schedule(250)
    }
  }

  function dispose() {
    disposed = true
    clearTimeout(retry)
    clearTimeout(settle)
  }
  return { refresh, notify, dispose }
}
