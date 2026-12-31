// Size the sky and landscape caches to the visible scene. Keep an extra
// strip for the water's reflected rays, including their horizontal wobble.
function reflectedScene(view, width, height, horizon, rect) {
  const z = 1 / rect.width
  const left = width * rect.x, top = height * rect.y
  view.setTransform(z, 0, 0, z, -left*z, -top*z)
  const bottom = top + height / z
  const water = (bottom - horizon) / (height - horizon)
  const sourceTop = water > 0 ? horizon * Math.max(0, 1 - water*.93 - .06) : horizon
  const x = Math.max(0, Math.floor(left - width*.036))
  const y = Math.max(0, Math.floor(Math.min(top, sourceTop)))
  const w = Math.ceil((Math.min(width, left + width/z + width*.036) - x)*z)
  const h = Math.max(1, Math.ceil((Math.min(horizon, bottom) - y)*z))
  return {
    layer() {
      const brush = surface(w, h)
      brush.setTransform(z, 0, 0, z, -x*z, -y*z)
      return brush
    },
    paste(target, source) {
      target.drawImage(source.canvas, x, y, w/z, h/z)
    },
    ripple(source, row, shift, dest, step) {
      if (dest+step < top || dest > bottom) return
      const pad = Math.abs(shift)+2
      view.drawImage(source.canvas, 0, (row-y)*z, w, 1, x+shift-pad, dest, w/z+2*pad, step)
    }
  }
}
