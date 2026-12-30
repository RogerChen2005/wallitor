// Runs inside the sandbox before the wallpaper. The callbacks for a single
// animation frame share one browser request and one timestamp.
;(() => {
  const schedule = window.requestAnimationFrame.bind(window)
  const cancel = window.cancelAnimationFrame.bind(window)
  const frames = new Map()
  // The encoded attribute is data, never inserted into a script literal.
  let params = JSON.parse(decodeURIComponent(document.currentScript.dataset.params || '{}'))
  function publishParams() {
    window.dispatchEvent(new CustomEvent('wallitor:params', { detail: params }))
  }
  let id = 0
  let handle
  let paused = false
  let customTrail = false
  function publishCursor(detail) {
    window.dispatchEvent(new CustomEvent('wallitor:cursor', { detail }))
  }
  // Local cache only. No IPC, subscriptions or permission requests travel
  // from this document to the host. The two initial states have no data.
  const freeze = Object.freeze
  const entries = Object.entries
  const pending = freeze({ status: 'pending', value: null })
  const unsupported = freeze({ status: 'unsupported', value: null })
  const topics = Object.create(null)
  for (const name of [
    'clock',
    'playback',
    'params',
    'system.theme',
    'system.language',
    'system.load',
    'system.power',
    'desktop.icons',
    'audio.spectrum',
    'layout',
    'cursor',
    'trail'
  ])
    topics[name] = { snapshot: pending, listeners: new Set() }

  function immutable(value) {
    if (value !== null && typeof value === 'object') {
      freeze(value)
      for (const [, child] of entries(value)) immutable(child)
    }
    return value
  }
  function get(name) {
    return typeof name === 'string' && topics[name] ? topics[name].snapshot : unsupported
  }
  function subscribe(name, callback) {
    if (typeof callback !== 'function') throw new TypeError('Expected a callback')
    const listeners = typeof name === 'string' ? topics[name]?.listeners : undefined
    const notify = (snapshot) => {
      try {
        callback(snapshot)
      } catch {
        console.warn('Wallitor subscriber failed')
      }
    }
    listeners?.add(notify)
    notify(get(name))
    return () => {
      listeners?.delete(notify)
    }
  }
  Object.defineProperty(window, 'wallitor', {
    value: freeze({ apiVersion: 1, get, subscribe }),
    writable: false,
    configurable: false
  })
  function receive(snapshots) {
    // Commit the entire Rust batch before invoking any subscriber. A listener
    // reading a second channel always observes the same or a newer batch.
    const changed = []
    for (const [name, snapshot] of entries(snapshots ?? topics)) {
      const topic = topics[name]
      if (!topic || (snapshots === null && topic.snapshot === pending)) continue
      topic.snapshot = snapshots === null ? pending : immutable(snapshot)
      changed.push(topic)
    }
    for (const { listeners, snapshot } of changed) {
      for (const fn of [...listeners]) if (listeners.has(fn)) fn(snapshot)
    }
  }
  // Transfer the port before the first wallpaper script. A second handshake
  // from that page or a replacement document cannot redirect the stream.
  const channel = window.MessageChannel && new window.MessageChannel()
  if (channel) {
    channel.port1.onmessage = ({ data: { type, detail } }) => {
      if (type === 'wallitor:api') {
        receive(detail)
      } else if (type === 'wallitor:params') {
        params = detail
        publishParams()
      } else if (type === 'wallitor:fps') {
        setFps(detail)
      } else if (type === 'wallitor:pause' || type === 'wallitor:resume') {
        setPlayback(type)
      } else if (type === 'wallitor:trail') {
        if (customTrail && !detail) publishCursor(null)
        customTrail = detail?.kind === 'custom'
        window.dispatchEvent(new CustomEvent(type, { detail }))
      } else if (type === 'wallitor:layout') {
        if (!paused || detail === null) window.dispatchEvent(new CustomEvent(type, { detail }))
      } else if (type === 'wallitor:cursor' && customTrail && !paused) publishCursor(detail)
    }
    parent.postMessage('wallitor:port', '*', [channel.port2])
    window.addEventListener(
      'pagehide',
      () => {
        channel.port1.close()
        receive(null)
      },
      { once: true }
    )
  }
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
    if (channel || source !== parent) return
    if (data?.type === 'wallitor:params') {
      params = data.params
      publishParams()
      return
    }
    if (data?.type === 'wallitor:fps') {
      setFps(data.fps)
      return
    }
    if (data === 'wallitor:pause' || data === 'wallitor:resume') setPlayback(data)
  })
  function setPlayback(data) {
    const shouldPause = data === 'wallitor:pause'
    if (paused === shouldPause) return
    paused = shouldPause
    if (paused) {
      if (customTrail) publishCursor(null)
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
  }
  let failed = false
  window.addEventListener('error', () => {
    failed = true
  })
  window.addEventListener(
    'load',
    () => {
      schedule(() => {
        publishParams()
        parent.postMessage(failed ? 'wallitor:failed' : 'wallitor:ready', '*')
      })
    },
    { once: true }
  )
})()
