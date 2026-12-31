import type { wpConfig } from './types'
import { normalizePersonalization, normalizeParams } from './personalization'

export function withPropertyDefaults(config: wpConfig, reset = false) {
  const params = Object.fromEntries(
    Object.entries(config.properties ?? {}).map(([name, prop]) => [name, prop.default])
  )
  return {
    ...(reset ? {} : config.option),
    params: normalizeParams({ ...params, ...(reset ? {} : config.option.params) })
  }
}

export function editableStyle(config: wpConfig, reset = false) {
  return normalizePersonalization(withPropertyDefaults(config, reset))
}

// Reset visual effects without granting or revoking desktop access.
export function resetEffects(config: wpConfig, current: ReturnType<typeof editableStyle>) {
  const defaults = editableStyle(config, true)
  if (config.info.media_type === 'html') {
    defaults.icon_mode = current.icon_mode === 'custom' ? 'custom' : 'off'
    defaults.sync_displays = current.sync_displays
    defaults.pointer = current.pointer
  }
  return defaults
}
