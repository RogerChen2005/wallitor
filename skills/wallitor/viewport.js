// Wallitor SDK · embedded in standalone samples by pnpm api:generate.
// Keep the host's CSS zoom. Allocate only the pixels that make it to screen.
function outputSize(width, height, dpr, budget = 3840*2160) {
  const scale = Math.min(dpr || 1, Math.sqrt(budget/Math.max(1,width*height)), 5120/Math.max(1,width,height))
  return [Math.max(2,Math.round(width*scale)), Math.max(2,Math.round(height*scale))]
}
function watchViewport(changed) {
  let current
  if (window.wallitor?.get) {
    let starting = true
    const stop = window.wallitor.subscribe('playback.viewport', ({status, value}) => {
      if (status !== 'ready') return
      const {width, height, zoom, visibleRect} = value
      const old = current
      current = value
      if (old?.width === width && old.height === height && old.zoom === zoom &&
          old.visibleRect.x === visibleRect.x && old.visibleRect.y === visibleRect.y) return
      if (!starting) changed()
    })
    starting = false
    window.addEventListener('pagehide', stop, {once:true})
  }
  // Standalone files and older hosts can also move across DPI boundaries.
  function watchDpi() {
    window.matchMedia?.('(resolution: '+devicePixelRatio+'dppx)').addEventListener('change', () => {
      watchDpi()
      changed()
    }, {once:true})
  }
  watchDpi()
  window.addEventListener('resize', changed)
  return (canvas, budget = 3840*2160) => {
    const dpr = devicePixelRatio || 1
    const w = innerWidth*dpr, h = innerHeight*dpr
    // Ignore a stale sample during a resize or a fixed offline demo fixture.
    const fresh = current && Math.abs(current.width-w)<4 && Math.abs(current.height-h)<4
    const width = fresh ? current.width : Math.max(1, Math.round(w))
    const height = fresh ? current.height : Math.max(1, Math.round(h))
    const rect = current?.visibleRect ?? {x:0,y:0,width:1,height:1}
    if (canvas.style) Object.assign(canvas.style, {
      position:'absolute', left:rect.x*100+'%', top:rect.y*100+'%',
      width:rect.width*100+'%', height:rect.height*100+'%'
    })
    const size = outputSize(width, height, 1, budget)
    canvas.width = size[0]
    canvas.height = size[1]
    return rect
  }
}
