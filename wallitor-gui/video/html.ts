import runtime from './frame.js?raw'

// srcdoc inherits the player's policy. The embedded page gets additional
// restrictions before any user markup and never shares the player's origin.
const prelude = (fps: number) => `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}</style>
<script data-fps="${fps}">${runtime}</script>`

export function htmlSurface(data: ArrayBuffer, fps = 0) {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(data)
  const frame = document.createElement('iframe')
  frame.sandbox.add('allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  frame.tabIndex = -1
  frame.style.opacity = '0'
  frame.srcdoc = prelude(Number(fps)) + source.replace(/^\s*<!doctype html\s*>/i, '')
  const controller = new AbortController()

  return {
    paused: false,
    prepare() {
      return new Promise<void>((resolve, reject) => {
        window.addEventListener(
          'message',
          (event) => {
            if (event.source !== frame.contentWindow || event.origin !== 'null') return
            if (event.data === 'wallitor:ready') resolve()
            else if (event.data === 'wallitor:failed') reject(new Error('wallitor:scriptFailed'))
            else return
            controller.abort()
          },
          { signal: controller.signal }
        )
        document.body.append(frame)
      })
    },
    show() {
      frame.style.opacity = '1'
    },
    setFps(next: number) {
      if (fps === next) return
      fps = next
      frame.contentWindow?.postMessage({ type: 'wallitor:fps', fps }, '*')
    },
    pause() {
      this.paused = true
      frame.contentWindow?.postMessage('wallitor:pause', '*')
    },
    async play() {
      this.paused = false
      frame.contentWindow?.postMessage('wallitor:resume', '*')
    },
    dispose() {
      controller.abort()
      frame.remove()
    }
  }
}
