<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, onDeactivated } from 'vue'
import { ElMessage } from 'element-plus'
import { Play, Square, Sparkles } from '@lucide/vue'
import { t, errorMessage } from '@/i18n'
import type { Cell } from '@/ts/types'
import { wallpaperId } from '@/ts/playback'
import {
  drawsCustomTrail,
  wallpaperStyle,
  videoUrl,
  type Personalization
} from '@/ts/personalization'
import { TrailRenderer } from '../../video/trail'
import { htmlSurface } from '../../video/html'
import { readHtml, type HtmlDocument } from '../../video/wallpaperApi'
import { IconShade, layoutEvent } from '../../video/desktopLayout'
import WallpaperCover from './WallpaperCover.vue'

const props = defineProps<{ cell: Cell; options: Required<Personalization> }>()
const box = ref<HTMLDivElement>()
const video = ref<HTMLVideoElement>()
const active = ref(false)
let renderer: TrailRenderer | undefined
let frame: ReturnType<typeof htmlSurface> | undefined
let animation = 0
let lastCustomPoint = -Infinity
let generation = 0
let timer: number | undefined
let shade: IconShade | undefined
const sample = [
  { x: 0.025, y: 0.05, width: 0.16, height: 0.64 },
  { x: 0.82, y: 0.05, width: 0.13, height: 0.28 }
]
function previewLayout() {
  // Preview never asks Explorer for the user's icons or display topology.
  shade?.paint(active.value && props.options.icon_mode === 'dim' ? sample : [])
  frame?.setLayout(layoutEvent(props.options, undefined, sample))
}
function stop() {
  shade?.clear()
  generation++
  frame?.dispose()
  frame = undefined
  clearTimeout(timer)
  active.value = false
  if (video.value) {
    video.value.pause()
    video.value.removeAttribute('src')
    video.value.load()
  }
  cancelAnimationFrame(animation)
  renderer?.clear()
}
function fail(error?: unknown) {
  stop()
  ElMessage.error(error ? errorMessage(error) : t('readOnlyPreview'))
}
async function start() {
  if (active.value) return stop()
  const token = ++generation
  const id = wallpaperId(props.cell.path)
  let media: HtmlDocument | undefined
  active.value = true
  try {
    if (props.cell.config.info.media_type === 'html') {
      const entry = props.cell.config.info.entry_point
      media = await readHtml(id, entry)
      if (token !== generation) return media.api.close()
      const surface = htmlSurface(media.data, 24, props.options.params, entry, media.api)
      frame = surface
      timer = window.setTimeout(() => {
        if (token === generation) fail()
      }, 10000)
      await surface.prepare(box.value!)
      if (token !== generation) return
      clearTimeout(timer)
      surface.setOptions(props.options)
      surface.show()
      surface.startApi()
    } else {
      video.value!.src = videoUrl(id)
      video.value!.playbackRate = props.options.speed
      await video.value!.play()
    }
    if (token === generation) previewLayout()
  } catch (e) {
    media?.api.close()
    if (token === generation) fail(e)
  }
}
function move(x: number, y: number) {
  renderer?.move(x, y)
  if (!props.options.pointer && !drawsCustomTrail(props.options.trail)) return
  // Preview input is local to this rectangle. Never subscribe the main
  // window to desktop sampling, even while testing an authored effect.
  const now = performance.now()
  if (!frame?.cursorReady || now - lastCustomPoint < 1000 / 24 - 0.5) return
  lastCustomPoint = now
  frame.moveCursor([x, y])
}
function pointer(e: PointerEvent) {
  if (props.options.trail.kind === 'off' && !(frame && props.options.pointer)) return
  const parent = box.value!.getBoundingClientRect()
  move((e.clientX - parent.left) / parent.width, (e.clientY - parent.top) / parent.height)
}
function leave() {
  cancelAnimationFrame(animation)
  frame?.moveCursor(null)
  lastCustomPoint = -Infinity
}
async function showTrail() {
  if (props.options.trail.kind === 'custom') {
    if (props.cell.config.info.media_type !== 'html') return
    if (!active.value) await start()
    if (!frame?.cursorReady) return
  }
  cancelAnimationFrame(animation)
  const now = performance.now()
  function draw(time: number) {
    const x = Math.min(1, (time - now) / 1000)
    move(0.1 + 0.8 * x, 0.45 + 0.24 * Math.sin(Math.PI * 2 * x))
    if (x < 1) animation = requestAnimationFrame(draw)
  }
  animation = requestAnimationFrame(draw)
}
function configure() {
  cancelAnimationFrame(animation)
  renderer?.configure(props.options.trail, 30)
  if (video.value) video.value.playbackRate = props.options.speed
  frame?.setOptions(props.options)
  previewLayout()
}
function visibility() {
  if (document.hidden) stop()
}
watch(() => props.options, configure, { deep: true })
onMounted(() => {
  shade = new IconShade(box.value!)
  renderer = new TrailRenderer(box.value!)
  configure()
  document.addEventListener('visibilitychange', visibility)
})
onBeforeUnmount(() => {
  stop()
  document.removeEventListener('visibilitychange', visibility)
})
onDeactivated(stop)
</script>
<template>
  <div ref="box" class="cover" @pointermove="pointer" @pointerleave="leave" @pointercancel="leave">
    <div class="still" :style="wallpaperStyle(options)"><WallpaperCover :cell="cell" /></div>
    <video
      v-show="active && cell.config.info.media_type !== 'html'"
      ref="video"
      :style="wallpaperStyle(options)"
      muted
      loop
      crossorigin="anonymous"
      @error="active && video?.hasAttribute('src') && fail()"
    ></video>
    <div class="tools">
      <button v-if="options.trail.kind !== 'off'" @click="showTrail">
        <Sparkles :size="14" />{{ t('testTrail') }}
      </button>
      <button @click="start">
        <Square v-if="active" :size="13" /><Play v-else :size="13" />{{
          t(active ? 'closePreview' : 'liveView')
        }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.cover {
  position: relative;
  isolation: isolate;
  aspect-ratio: 16/9;
  overflow: hidden;
  border-radius: 11px;
  background: #10141b;
}
.still,
video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  background: #10141b;
}
.still :deep(img) {
  object-fit: inherit;
  object-position: inherit;
}
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  position: absolute;
  bottom: 8px;
  right: 8px;
  z-index: 10;
}
.tools button {
  color: white;
  background: rgb(7 16 31 / 79%);
  display: flex;
  gap: 5px;
  align-items: center;
  font-size: 12px;
  padding: 6px 8px;
  border-radius: 7px;
}
</style>
