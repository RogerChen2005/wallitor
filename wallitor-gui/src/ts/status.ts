import type { Display, PauseState } from './playback'
import { t } from '@/i18n'

export function layout(displays: Display[]) {
  if (!displays.length) return []
  const left = Math.min(...displays.map((d) => d.x))
  const top = Math.min(...displays.map((d) => d.y))
  const width = Math.max(...displays.map((d) => d.x + d.width)) - left
  const height = Math.max(...displays.map((d) => d.y + d.height)) - top
  // Normalize the virtual desktop into a 2:1 canvas with equal pixel scales.
  const scale = Math.min(100 / width, 50 / height)
  return displays.map((d) => ({
    left: 50 + (d.x - left - width / 2) * scale + '%',
    top: 50 + (d.y - top - height / 2) * scale * 2 + '%',
    width: d.width * scale + '%',
    height: d.height * scale * 2 + '%'
  }))
}

export function reasons(state: PauseState, display?: string) {
  const lines: { text: string; program?: string }[] = []
  if (state.manual) lines.push({ text: t('manualReason') })
  const sources = state.sources.filter((source) => !display || source.display === display)
  for (const source of sources) {
    const label = source.kind === 'maximized' ? t('maxReason') : t('fullReason')
    const name = [source.title, source.program || source.class].filter(Boolean).join(' · ')
    lines.push({
      text: label + ' · ' + (name || 'PID ' + source.pid),
      program: source.program || undefined
    })
  }
  if (!sources.length) {
    if (state.fullscreen) lines.push({ text: t('fullReason') })
    if (state.maximized) lines.push({ text: t('maxReason') })
  }
  if (state.battery) lines.push({ text: t('batteryReason') })
  return lines
}
