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
  let syncLegacyCursor
  function publishCursor(detail) {
    window.dispatchEvent(new CustomEvent('wallitor:cursor', { detail }))
  }
  // The private port carries only channel interest and aggregate frame rate
  // upstream. The host never accepts grants, paths or commands from this page.
  const freeze = Object.freeze
  const entries = Object.entries
  const pending = freeze({ status: 'pending', value: null })
  const unsupported = freeze({ status: 'unsupported', value: null })
  const topics = Object.create(null)
  for (const row of (document.currentScript.dataset.channels || '').split(',')) {
    if (!row) continue
    const [name, period] = row.split(':')
    topics[name] = { snapshot: pending, listeners: new Set(), period: Number(period), next: 0 }
  }
  const once = new Set()
  const monotonic = window.performance?.now.bind(window.performance) ?? Date.now
  let queued = false
  let lastWatch = ''
  let measure = false
  let rateStart
  let frameCount = 0
  function demand() {
    if (!send || queued) return
    queued = true
    Promise.resolve().then(() => {
      queued = false
      const watch = []
      for (const [name, topic] of entries(topics)) {
        if (topic.listeners.size) {
          watch.push(name)
          once.delete(name)
        }
      }
      const next = watch.join(',')
      if (lastWatch === next && !once.size) return
      lastWatch = next
      measure = watch.includes('playback.fps')
      if (!measure) rateStart = undefined
      send?.({ type: 'wallitor:demand', watch, once: [...once] })
      once.clear()
    })
  }

  function immutable(value) {
    if (value !== null && typeof value === 'object') {
      freeze(value)
      for (const [, child] of entries(value)) immutable(child)
    }
    return value
  }
  function get(name) {
    const topic = typeof name === 'string' && topics[name]
    if (!topic) return unsupported
    // A permission change replaces the document. Legacy effects, however,
    // can become enabled by changing a setting on this same page.
    if (topic.snapshot.status === 'denied' && !['layout', 'cursor', 'trail'].includes(name))
      return topic.snapshot
    if (send && !topic.listeners.size) {
      const now = monotonic()
      if (now >= topic.next) {
        topic.next = paused ? Infinity : now + (topic.period || 100)
        once.add(name)
        demand()
      }
    }
    return topic.snapshot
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
    if (listeners?.size === 1) demand()
    notify(get(name))
    return () => {
      if (listeners?.delete(notify) && !listeners.size) demand()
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
  const send = channel?.port1.postMessage?.bind(channel.port1)
  if (channel) {
    channel.port1.onmessage = ({ data: { type, detail } }) => {
      if (type === 'wallitor:api') {
        receive(detail)
      } else if (type === 'wallitor:metrics') {
        for (const key of ['playback.reason', 'playback.fps']) {
          if (topics[key]) topics[key].next = 0
        }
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
        syncLegacyCursor?.()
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

  // Keep 1.3 event listeners on the same demand path. Do not sample cursor
  // positions or enumerate the desktop merely because an effect is enabled.
  if (send && topics.cursor && window.removeEventListener) {
    const add = window.addEventListener
    const remove = window.removeEventListener
    const legacy = new Map([
      ['wallitor:cursor', ['trail']],
      ['wallitor:layout', ['layout']],
      ['wallitor:trail', ['trail']]
    ])
    const tracked = new Set()
    // A legacy trail listener alone must not start cursor sampling when a
    // wallpaper has independent pointer permission but custom trails are off.
    const cursorMarker = () => {}
    syncLegacyCursor = () => {
      if (customTrail && [...tracked].some((item) => item.type === 'wallitor:cursor'))
        topics.cursor.listeners.add(cursorMarker)
      else topics.cursor.listeners.delete(cursorMarker)
      demand()
    }
    const capture = (options) => (typeof options === 'boolean' ? options : !!options?.capture)
    function find(type, listener, options) {
      for (const item of tracked)
        if (item.type === type && item.listener === listener && item.capture === capture(options))
          return item
    }
    window.addEventListener = function (type, listener, options) {
      const keys = legacy.get(type)
      if (!keys || !listener || (this && this !== window))
        return add.call(this || window, type, listener, options)
      if (options?.signal?.aborted || find(type, listener, options)) return
      const item = { type, listener, capture: capture(options) }
      item.clear = () => {
        if (!tracked.delete(item)) return
        remove.call(window, type, item.handle, item.capture)
        options?.signal?.removeEventListener('abort', item.clear)
        for (const key of keys) topics[key].listeners.delete(item.marker)
        syncLegacyCursor()
      }
      item.handle = (event) => {
        if (options?.once) item.clear()
        if (typeof listener === 'function') listener.call(window, event)
        else listener.handleEvent(event)
      }
      item.marker = () => {}
      add.call(window, type, item.handle, options)
      tracked.add(item)
      options?.signal?.addEventListener('abort', item.clear, { once: true })
      for (const key of keys) topics[key].listeners.add(item.marker)
      syncLegacyCursor()
    }
    window.removeEventListener = function (type, listener, options) {
      const item = legacy.has(type) && (!this || this === window) && find(type, listener, options)
      if (item) item.clear()
      else remove.call(this || window, type, listener, options)
    }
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
      if (measure) {
        if (rateStart === undefined) {
          rateStart = time
          frameCount = 0
        } else {
          frameCount++
        }
        if (time - rateStart >= 1000) {
          send({
            type: 'wallitor:rate',
            actual: Math.round((frameCount * 1000) / (time - rateStart))
          })
          frameCount = 0
          rateStart = time
        }
      }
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
    for (const [, topic] of entries(topics)) {
      topic.next = 0
      if (!topic.listeners.size) topic.snapshot = pending
    }
    if (paused) {
      rateStart = undefined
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
