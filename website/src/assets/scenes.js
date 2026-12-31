;(() => {
  'use strict'
  const root = document.documentElement
  const zh = root.lang === 'zh-CN'
  const base = root.dataset.root
  const samples = new Map(
    Array.from(document.querySelector('#sample-list').content.children, (item) => [
      item.dataset.id,
      item.dataset
    ])
  )
  const modal = document.querySelector('#preview')
  const stage = modal.querySelector('.stage')
  const sky = document.querySelector('.sky')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const frames = new Map()
  let featured, current

  // The child gets the desktop's restricted player prelude with a fixed
  // synthetic batch. There is no native command bridge or live data source.
  function createScene(element, id, button, paused = false) {
    const sample = samples.get(id)
    if (!sample) return
    const scene = { paused, visible: true }
    let port
    let frame
    let deadline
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
      port?.postMessage({ type: wait ? 'wallitor:pause' : 'wallitor:resume' })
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
        port.postMessage({ type: 'wallitor:api', detail: window.wallitorDemo })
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
      modal.querySelector('.scene-note').textContent =
        id === 'tide-clock' ? (zh ? '静态模拟数据' : 'Simulated data') : note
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
