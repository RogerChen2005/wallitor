;(() => {
  'use strict'
  // Download reviewed bytes under their original names, even if a proxy
  // changes the response for HTML or a browser opens a local file in a tab.
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[download]')
    if (!link) return
    const source = window.wallitorSources?.[link.download]
    if (typeof source !== 'string') return
    event.preventDefault()
    const download = document.createElement('a')
    download.href = URL.createObjectURL(new Blob([source], { type: 'application/octet-stream' }))
    download.download = link.download
    download.click()
    setTimeout(() => URL.revokeObjectURL(download.href), 60000)
  })

  const list = document.querySelector('#sample-list')
  if (!list) return
  const zh = list.dataset.lang === 'zh'
  const base = list.dataset.base
  const samples = new Map(
    Array.from(list.content.children, (item) => [item.dataset.id, item.dataset])
  )
  const modal = document.querySelector('#preview')
  const stage = modal.querySelector('.stage')
  const sky = document.querySelector('.hero .sky[data-scene]')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const frames = new Map()
  let featured, current

  // Only the two pointer-aware samples receive local stage coordinates.
  // Keep pointer listeners off the surrounding document.
  const pointerScenes = new Set(['fishing-village', 'gargantua'])
  const beatScenes = new Set(['bloom', 'gargantua'])
  const timeScenes = new Set(['aurora', 'autumn-canal'])
  const viewportKey = 'playback.viewport'
  function previewViewport(frame, entry) {
    const scaleFactor = window.devicePixelRatio || 1
    const pixels = entry?.devicePixelContentBoxSize?.[0]
    const bounds = entry?.contentRect ?? frame.getBoundingClientRect()
    const width = pixels?.inlineSize ?? Math.round(bounds.width * scaleFactor)
    const height = pixels?.blockSize ?? Math.round(bounds.height * scaleFactor)
    if (!width || !height) return { status: 'unavailable', value: null }
    return {
      status: 'ready',
      value: { ...window.wallitorDemo[viewportKey].value, width, height, scaleFactor }
    }
  }
  function watchViewport(frame, port) {
    const observer = new ResizeObserver(([entry]) => {
      port.postMessage({ type: 'wallitor:api', detail: { [viewportKey]: previewViewport(frame, entry) } })
    })
    try {
      observer.observe(frame, { box: 'device-pixel-content-box' })
    } catch {
      observer.observe(frame)
    }
    return () => observer.disconnect()
  }
  function stagePointer(element, port) {
    const control = new AbortController()
    const options = { signal: control.signal, passive: true }
    let previous = null
    function publish(value) {
      if (value?.x === previous?.x && value?.y === previous?.y) return
      previous = value
      port.postMessage({ type: 'wallitor:api', detail: { cursor: { status: 'ready', value } } })
    }
    const reset = () => publish(null)
    element.addEventListener(
      'pointermove',
      (event) => {
        const { left, top, width, height } = element.getBoundingClientRect()
        const x = (event.clientX - left) / width
        const y = (event.clientY - top) / height
        if (x >= 0 && x <= 1 && y >= 0 && y <= 1) publish({ x, y })
        else reset()
      },
      options
    )
    element.addEventListener('pointerleave', reset, options)
    element.addEventListener('pointercancel', reset, options)
    return () => {
      control.abort()
      reset()
    }
  }

  // Animate the SDK fixture, without requesting audio or playing sound.
  // Each pulse excites low bins first, with slower changes in the upper bands.
  function previewAudio(port, key) {
    const fixture = window.wallitorDemo[key].value
    let tick = 0
    const timer = setInterval(() => {
      const phase = tick++ % 12
      if (key === 'audio.beat') {
        const strength = phase ? 0 : fixture.strength
        const bass = fixture.bass - fixture.strength * (1 - Math.exp(-phase / 2.1))
        port.postMessage({
          type: 'wallitor:api',
          detail: { [key]: { status: 'ready', value: { strength, bass } } }
        })
        return
      }
      const pulse = Math.exp(-phase / 2.1) * (tick % 24 < 12 ? 1 : 0.74)
      const bands = fixture.bands.map((v, i) => {
        if (i < 6) return 0.06 + pulse * (0.87 - 0.048 * i)
        return v * (0.63 + 0.32 * Math.sin(tick * 0.35 - i * 0.57) + 0.23 * pulse)
      })
      port.postMessage({
        type: 'wallitor:api',
        detail: { 'audio.spectrum': { status: 'ready', value: { level: 0.12 + pulse * 0.55, bands } } }
      })
    }, 50)
    return () => clearInterval(timer)
  }

  // Advance half an hour per second in the two time-of-day demos.
  // Use the SDK fixture's date and leave the clock wallpaper at its own time.
  function previewDay(port) {
    const day = new Date(window.wallitorDemo.clock.value.unixMs)
    day.setHours(17, 0, 0, 0)
    const timer = setInterval(() => {
      const unixMs = day.setMinutes(day.getMinutes() + 30)
      port.postMessage({
        type: 'wallitor:api',
        detail: { clock: { status: 'ready', value: { unixMs } } }
      })
    }, 1000)
    return () => clearInterval(timer)
  }

  // The child gets the desktop's restricted prelude with synthetic data.
  // Nothing here connects to a desktop runtime.
  function createScene(element, id, button, paused = false) {
    const sample = samples.get(id)
    if (!sample) return
    const scene = { paused, visible: true }
    let port
    let frame
    let deadline
    const effects = new Map()
    effects.set(viewportKey, () => watchViewport(frame, port))
    if (pointerScenes.has(id)) effects.set('cursor', () => stagePointer(element, port))
    if (beatScenes.has(id)) effects.set('audio.beat', () => previewAudio(port, 'audio.beat'))
    if (id === 'tide-clock') effects.set('audio.spectrum', () => previewAudio(port, 'audio.spectrum'))
    if (timeScenes.has(id)) effects.set('clock', () => previewDay(port))
    const running = new Map()
    let watching = new Set()
    function updateEffect(wait) {
      for (const [key, start] of effects) {
        if (wait || (element !== stage && key !== viewportKey) || !watching.has(key)) {
          running.get(key)?.()
          running.delete(key)
        } else if (!running.has(key)) running.set(key, start())
      }
    }
    function fallback() {
      scene.destroy()
      button.hidden = true
      if (element === stage)
        modal.querySelector('.scene-note').textContent = zh
          ? '动态预览不可用，已显示封面。'
          : 'Showing the cover. Animation unavailable.'
    }
    function load() {
      frame = document.createElement('iframe')
      frame.title = sample.title
      frame.tabIndex = -1
      frame.sandbox.add('allow-scripts')
      frame.setAttribute(
        'allow',
        "camera 'none'; microphone 'none'; geolocation 'none'; display-capture 'none'; clipboard-read 'none'; clipboard-write 'none'"
      )
      frame.referrerPolicy = 'no-referrer'
      if (pointerScenes.has(id)) frame.style.pointerEvents = 'none'
      // Build the sandbox from the same inert strings used for download.
      // A separately served HTML response can be rewritten in transit.
      const source = window.wallitorSources?.[id + '.html']
      if (!source || !window.wallitorPrelude) return fallback()
      frame.srcdoc = window.wallitorPrelude + source.replace(/^\s*<!doctype html>/i, '')
      element.append(frame)
      frames.set(frame.contentWindow, scene)
      // A blocked frame never sends a handshake.
      deadline = setTimeout(fallback, 15000)
    }
    scene.update = () => {
      const wait =
        scene.paused || !scene.visible || document.hidden || (element === sky && modal.open)
      if (!wait && !frame) load()
      if (wait) updateEffect(true)
      port?.postMessage({ type: wait ? 'wallitor:pause' : 'wallitor:resume' })
      if (!wait) updateEffect(false)
      button.toggleAttribute('data-paused', scene.paused)
      const label = scene.paused
        ? zh
          ? '播放动画'
          : 'Play animation'
        : zh
          ? '暂停动画'
          : 'Pause animation'
      button.setAttribute('aria-label', label)
      button.title = label
    }
    scene.message = (event) => {
      if (event.data === 'wallitor:port' && event.ports[0] && !port) {
        port = event.ports[0]
        port.onmessage = ({ data }) => {
          if (data?.type !== 'wallitor:demand' || !Array.isArray(data.watch) || !Array.isArray(data.once)) return
          // Send the initial fixture only to new subscriptions and one-shot
          // readers. An unrelated change must not reset a live spectrum.
          const requested = new Set([...data.once, ...data.watch.filter((key) => !watching.has(key))])
          watching = new Set(data.watch)
          const detail = Object.fromEntries(
            [...requested].filter((key) => key !== viewportKey && Object.hasOwn(window.wallitorDemo, key))
              .map((key) => [key, window.wallitorDemo[key]])
          )
          // Subscriptions get their first dimensions directly from ResizeObserver.
          if (requested.has(viewportKey) && !watching.has(viewportKey))
            detail[viewportKey] = previewViewport(frame)
          if (requested.has('cursor') && pointerScenes.has(id) && element === stage)
            detail.cursor = { status: 'ready', value: null }
          if (Object.keys(detail).length) port.postMessage({ type: 'wallitor:api', detail })
          updateEffect(scene.paused || !scene.visible || document.hidden || (element === sky && modal.open))
        }
        scene.update()
      } else if (event.data === 'wallitor:ready' && port) {
        clearTimeout(deadline)
        frame.classList.add('ready')
      } else if (event.data === 'wallitor:failed') {
        fallback()
      }
    }
    scene.destroy = () => {
      clearTimeout(deadline)
      if (frame) frames.delete(frame.contentWindow)
      updateEffect(true)
      if (port) port.onmessage = null
      frame?.remove()
      port?.close()
      button.onclick = null
    }
    button.hidden = false
    button.onclick = () => {
      scene.paused = !scene.paused
      scene.update()
    }
    scene.update()
    return scene
  }
  window.addEventListener('message', (event) => {
    if (event.origin === 'null') frames.get(event.source)?.message(event)
  })
  if (sky) {
    featured = createScene(
      sky,
      sky.dataset.scene,
      document.querySelector('.hero [data-motion]'),
      reduced.matches
    )
    new IntersectionObserver(([entry]) => {
      featured.visible = entry.isIntersecting
      featured.update()
    }).observe(sky)
    reduced.addEventListener('change', () => {
      featured.paused = reduced.matches
      featured.update()
    })
  }
  document.addEventListener('visibilitychange', () => {
    featured?.update()
    current?.update()
  })
  for (const button of document.querySelectorAll('[data-preview]')) {
    button.addEventListener('click', () => {
      const item = samples.get(button.dataset.preview)
      if (!item) return
      const { id, title, note, guide } = item
      modal.querySelector('#scene-title').textContent = title
      const download = modal.querySelector('#scene-save')
      download.download = id + '.html'
      download.href = base + 'downloads/' + download.download + '.txt'
      modal.querySelector('#scene-guide').href = guide
      const hint = modal.querySelector('.scene-note')
      if (id === 'tide-clock' || beatScenes.has(id))
        hint.textContent = zh ? '模拟节拍 · 不采集音频' : 'Simulated beat · No audio capture'
      else if (timeScenes.has(id))
        hint.textContent = zh ? '模拟时间 · 每秒推进半小时' : 'Simulated time · 30 minutes per second'
      else hint.textContent = note
      stage.style.backgroundImage = 'url("' + base + 'covers/' + id + '.jpg")'
      modal.showModal()
      featured?.update()
      current = createScene(stage, id, modal.querySelector('[data-motion]'))
    })
  }
  modal.querySelector('.close').onclick = () => modal.close()
  modal.addEventListener('click', (event) => {
    if (event.target === modal) modal.close()
  })
  modal.addEventListener('close', () => {
    current?.destroy()
    current = undefined
    featured?.update()
  })
})()
