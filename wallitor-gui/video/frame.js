// Runs inside the sandbox before the wallpaper. The callbacks for a single
// animation frame share one browser request and one timestamp.
;(() => {
  const schedule = window.requestAnimationFrame.bind(window)
  const cancel = window.cancelAnimationFrame.bind(window)
  const frames = new Map()
  let id = 0
  let handle
  let paused = false
  let animations = []
  let interval = 0
  let nextFrame = 0

  function setFps(fps) {
    interval = [15, 24, 30, 60].includes(fps) ? 1000 / fps : 0
    nextFrame = 0
  }
  setFps(Number(document.currentScript.dataset.fps))

  function queue() {
    if (!paused && frames.size && handle === undefined) handle = schedule(tick)
  }
  function stop() {
    if (handle !== undefined) cancel(handle)
    handle = undefined
  }
  function tick(time) {
    handle = undefined
    if (paused) return
    if (time + 0.5 >= nextFrame) {
      // Carry fractional deadlines forward, e.g. 24 fps on a 60 Hz display.
      nextFrame = (time - nextFrame >= interval ? time : nextFrame) + interval
      const last = id
      for (const [key, callback] of frames) {
        if (key > last) break
        frames.delete(key)
        try {
          callback.call(window, time)
        } catch (error) {
          window.reportError(error)
        }
      }
    }
    queue()
  }

  window.requestAnimationFrame = (callback) => {
    if (typeof callback !== 'function') throw new TypeError('Expected a frame callback')
    const key = ++id
    frames.set(key, callback)
    queue()
    return key
  }
  window.cancelAnimationFrame = (key) => {
    frames.delete(key)
    if (!frames.size) stop()
  }
  window.addEventListener('message', ({ source, data }) => {
    if (source !== parent) return
    if (data?.type === 'wallitor:fps') {
      setFps(data.fps)
      return
    }
    if (!['wallitor:pause', 'wallitor:resume'].includes(data)) return
    const shouldPause = data === 'wallitor:pause'
    if (paused === shouldPause) return
    paused = shouldPause
    if (paused) {
      stop()
      animations = document.getAnimations().filter((animation) => animation.playState === 'running')
      for (const animation of animations) animation.pause()
    } else {
      nextFrame = 0
      queue()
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
