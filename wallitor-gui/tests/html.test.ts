import { afterEach, describe, expect, it, vi } from 'vitest'
import { htmlSurface } from '../video/html'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const host = new EventTarget()
  const frame = {
    contentWindow: { postMessage: vi.fn() },
    sandbox: { add: vi.fn() },
    srcdoc: '',
    remove: vi.fn(),
    style: { opacity: '' }
  }
  vi.stubGlobal('window', host)
  vi.stubGlobal('document', { createElement: () => frame, body: { append: vi.fn() } })
  const html = '<!DOCTYPE html><script>runWallpaper()</script>'
  const surface = htmlSurface(new TextEncoder().encode(html).buffer)
  const message = (data: string, source: object = frame.contentWindow, origin = 'null') => {
    host.dispatchEvent(Object.assign(new Event('message'), { source, origin, data }))
  }
  return { surface, frame, message }
}

describe('HTML wallpaper', () => {
  it('only accepts readiness from the sandbox and forwards pause and resume', async () => {
    const { surface, frame, message } = setup()
    const ready = surface.prepare()
    expect(frame.sandbox.add.mock.calls).toEqual([['allow-scripts']])
    expect(frame.srcdoc).toMatch(/default-src 'none'[\s\S]*runWallpaper\(\)/)
    expect(frame.style.opacity).toBe('0')
    message('wallitor:failed', {})
    message('wallitor:failed', frame.contentWindow, 'https://example.org')
    message('wallitor:ready')
    await ready
    surface.show()
    expect(frame.style.opacity).toBe('1')
    surface.pause()
    expect(surface.paused).toBe(true)
    await surface.play()
    expect(surface.paused).toBe(false)
    expect(frame.contentWindow.postMessage.mock.calls).toEqual([
      ['wallitor:pause', '*'],
      ['wallitor:resume', '*']
    ])
    surface.dispose()
    expect(frame.remove).toHaveBeenCalledOnce()
  })

  it('reports a script error before showing the candidate', async () => {
    const { surface, frame, message } = setup()
    const ready = surface.prepare()
    message('wallitor:failed')
    await expect(ready).rejects.toThrow('脚本执行失败')
    expect(frame.style.opacity).toBe('0')
    surface.dispose()
  })
})
