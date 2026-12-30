// Playwright installs this before the real Wallitor runtime in the isolated
// preview only. Count actual requests without driving an idle page at 60 Hz.
;(() => {
  if (window === window.top) return
  for (const api of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
    Object.defineProperty(window, api, { value: undefined })
  }
  const now = performance.now.bind(performance)
  const schedule = window.requestAnimationFrame.bind(window)
  let start = now()
  let last
  let frames = 0
  let busy = 0
  let intervals = []
  window.requestAnimationFrame = (callback) =>
    schedule((timestamp) => {
      if (timestamp !== last && intervals.length < 12000) {
        if (last !== undefined) intervals.push(timestamp - last)
        last = timestamp
        frames++
      }
      const before = now()
      try {
        callback.call(window, timestamp)
      } finally {
        busy += now() - before
      }
    })
  const rounded = (x) => Math.round(x * 100) / 100
  Object.defineProperty(window, 'wallitorAgentSample', {
    value: () => {
      const elapsed = now() - start
      const n = intervals.length
      intervals.sort((a, b) => a - b)
      const result = {
        frames,
        elapsedMs: rounded(elapsed),
        fps: elapsed ? rounded((1000 * frames) / elapsed) : 0,
        meanIntervalMs: n ? rounded(intervals.reduce((a, b) => a + b, 0) / n) : null,
        p95IntervalMs: n ? rounded(intervals[Math.ceil(0.95 * n) - 1]) : null,
        meanCallbackMs: frames ? rounded(busy / frames) : null
      }
      start = now()
      last = undefined
      frames = busy = 0
      intervals = []
      return result
    }
  })
})()
