// A project wallpaper can own its entire trail renderer. No pointer access
// is requested here. Wallitor supplies points only in Drawn by wallpaper mode.
const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
const stars = Array.from({ length: 600 }, () => [Math.random(), Math.random(), Math.random()])
const points = []
let style = null
let count = 240
let animation = 0

function resize() {
  const ratio = Math.min(1, 1920 / innerWidth, 1080 / innerHeight)
  canvas.width = Math.round(innerWidth * ratio)
  canvas.height = Math.round(innerHeight * ratio)
  draw()
}

function draw() {
  cancelAnimationFrame(animation)
  const { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = '#fcfaff'
  for (let i = 0; i < count; i++) {
    const [x, y, intensity] = stars[i]
    const radius = 0.35 + intensity * intensity * 1.25
    ctx.globalAlpha = 0.2 + intensity * 0.8
    ctx.beginPath()
    ctx.arc(x * width, y * height, radius, 0, Math.PI * 2)
    ctx.fill()
  }

  // The comet breaks into glints as it fades. Sleep between gestures.
  if (!style || !points.length) return
  const now = performance.now()
  while (points.length && now - points[0].born >= style.duration) points.shift()
  ctx.fillStyle = style.color
  for (const point of points) {
    const age = (now - point.born) / style.duration
    const x = point.x * width + age * point.wind
    const y = point.y * height - age * age * 40
    const radius = 9 * (1 - age)
    ctx.globalAlpha = (1 - age) * style.opacity / 100
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4 + age * 1.5
      const r = i % 2 ? radius * 0.28 : radius
      ctx.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r)
    }
    ctx.fill()
  }
  if (points.length) animation = requestAnimationFrame(draw)
}

window.addEventListener('wallitor:params', ({ detail }) => {
  document.documentElement.style.setProperty('--sky', detail.sky)
  count = detail.stars
  draw()
})
window.addEventListener('wallitor:trail', ({ detail }) => {
  style = detail
  points.length = 0
  draw()
})
window.addEventListener('wallitor:cursor', ({ detail }) => {
  if (style && detail) {
    points.push({ ...detail, born: performance.now(), wind: (Math.random() - 0.5) * 60 })
    if (points.length > style.count) points.shift()
  } else {
    points.length = 0
  }
  draw()
})
window.addEventListener('resize', resize)
resize()
