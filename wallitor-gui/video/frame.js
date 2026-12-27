// Runs inside the sandbox, before the wallpaper's scripts. Keep callbacks that
// were scheduled before a pause, including their original cancellation IDs.
;(() => {
  const schedule = window.requestAnimationFrame.bind(window)
  const cancel = window.cancelAnimationFrame.bind(window)
  const frames = new Map()
  let id = 0
  let paused = false
  let animations = []

  function queue(key, entry) {
    entry.handle = schedule((time) => {
      frames.delete(key)
      entry.callback(time)
    })
  }

  window.requestAnimationFrame = (callback) => {
    const key = ++id
    const entry = { callback }
    frames.set(key, entry)
    if (!paused) queue(key, entry)
    return key
  }
  window.cancelAnimationFrame = (key) => {
    cancel(frames.get(key)?.handle)
    frames.delete(key)
  }
  window.addEventListener('message', ({ source, data }) => {
    if (source !== parent || !['wallitor:pause', 'wallitor:resume'].includes(data)) return
    paused = data === 'wallitor:pause'
    if (paused) {
      for (const entry of frames.values()) cancel(entry.handle)
      animations = document.getAnimations().filter((animation) => animation.playState === 'running')
      for (const animation of animations) animation.pause()
    } else {
      frames.forEach((entry, key) => queue(key, entry))
      for (const animation of animations) animation.play()
      animations = []
    }
    window.dispatchEvent(new Event(data))
  })
  let failed = false
  window.addEventListener('error', () => {
    failed = true
  })
  window.addEventListener(
    'load',
    () => {
      schedule(() => parent.postMessage(failed ? 'wallitor:failed' : 'wallitor:ready', '*'))
    },
    { once: true }
  )
})()
