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
