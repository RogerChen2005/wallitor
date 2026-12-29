<script setup lang="ts">
import { t } from '@/i18n'
import type { wpConfig } from '@/ts/types'
import type { Personalization } from '@/ts/personalization'
import { editableStyle } from '@/ts/properties'
import { RotateCcw, ChevronRight } from '@lucide/vue'
defineProps<{ config: wpConfig }>()
const style = defineModel<Required<Personalization>>({ required: true })
const dimensions = [
  ['zoom', 'scaleZoom', 1, 3, 0.05],
  ['x', 'anchorX', 0, 100, 1],
  ['y', 'anchorY', 0, 100, 1]
] as const
const trail = [
  ['duration', 'trailDuration', 100, 1500, 10, 'ms'],
  ['count', 'trailCount', 4, 64, 1, ''],
  ['opacity', 'trailOpacity', 0, 100, 1, '%']
] as const
</script>
<template>
  <div class="effects">
    <div class="section">
      <strong>{{ t('personalize') }}</strong>
      <button
        class="icon-button"
        type="button"
        :aria-label="t('resetStyle')"
        :title="t('resetStyle')"
        @click="style = editableStyle(config, true)"
      >
        <RotateCcw :size="17" />
      </button>
    </div>
    <template v-if="config.info.media_type !== 'html'">
      <label
        >{{ t('videoVolume')
        }}<input type="range" min="0" max="100" v-model.number="style.volume" /><output
          >{{ style.volume }}%</output
        ></label
      >
      <label
        >{{ t('videoSpeed')
        }}<input type="range" min=".25" max="4" step=".05" v-model.number="style.speed" /><output
          >{{ style.speed }}×</output
        ></label
      >
      <label
        >{{ t('fitMode')
        }}<select v-model="style.fit">
          <option value="cover">{{ t('fitCover') }}</option>
          <option value="contain">{{ t('fitContain') }}</option>
          <option value="fill">{{ t('fitFill') }}</option>
          <option value="none">{{ t('fitNone') }}</option>
        </select></label
      >
    </template>
    <template v-if="config.properties && Object.keys(config.properties).length">
      <h3>{{ t('customParams') }}</h3>
      <label v-for="(property, key) in config.properties" :key="key">
        <span>{{ property.label }}</span>
        <template v-if="property.type === 'range'">
          <input
            v-model.number="style.params[key]"
            type="range"
            :min="property.min"
            :max="property.max"
            :step="property.step || 1"
          />
          <output>{{ style.params[key] }}</output>
        </template>
        <input v-else-if="property.type === 'color'" v-model="style.params[key]" type="color" />
        <input v-else-if="property.type === 'toggle'" v-model="style.params[key]" type="checkbox" />
        <select v-else-if="property.type === 'select'" v-model="style.params[key]">
          <option v-for="value in property.options" :key="value" :value="value">{{ value }}</option>
        </select>
      </label>
    </template>
    <details>
      <summary><ChevronRight />{{ t('framing') }}</summary>
      <label v-for="[key, name, lo, hi, step] in dimensions" :key="key"
        >{{ t(name) }}
        <input type="range" :min="lo" :max="hi" :step="step" v-model.number="style[key]" />
        <output>{{ style[key] }}{{ key === 'zoom' ? '×' : '%' }}</output>
      </label>
    </details>
    <label
      >{{ t('cursorTrail') }}
      <select v-model="style.trail.kind">
        <option value="off">{{ t('off') }}</option>
        <option value="light">{{ t('lightTrail') }}</option>
        <option value="stars">{{ t('starsTrail') }}</option>
        <option value="fireflies">{{ t('firefliesTrail') }}</option>
        <option v-if="config.info.media_type === 'html'" value="custom">
          {{ t('trailCustom') }}
        </option>
      </select>
    </label>
    <template v-if="style.trail.kind !== 'off'">
      <label>{{ t('trailColor') }}<input v-model="style.trail.color" type="color" /></label>
      <label v-for="[key, name, lo, hi, step, unit] in trail" :key="key"
        >{{ t(name) }}
        <input type="range" :min="lo" :max="hi" :step="step" v-model.number="style.trail[key]" />
        <output>{{ style.trail[key] }}{{ unit }}</output>
      </label>
    </template>
  </div>
</template>
<style scoped>
.effects {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  min-width: 0;
  font-size: 13px;
}
.section,
label,
summary {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 32px;
}
.section,
label {
  justify-content: space-between;
}
summary {
  cursor: pointer;
  gap: 6px;
}
summary,
.icon-button {
  color: var(--muted);
}
summary:hover,
.icon-button:hover {
  color: var(--accent);
}
details[open] summary svg {
  transform: rotate(90deg);
}
details label {
  margin-top: 6px;
}
h3 {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}
strong {
  font-size: 16px;
}
label span {
  max-width: 48%;
  overflow-wrap: anywhere;
}
input,
select {
  accent-color: var(--accent);
}
input:enabled,
select:enabled {
  cursor: pointer;
}
input[type='range'] {
  min-width: 44px;
  max-width: 48%;
  height: 24px;
  flex: 1;
  margin: 0 0 0 auto;
}
input[type='color'] {
  width: 32px;
  height: 32px;
  padding: 3px;
  border: 1px solid var(--bd-color);
  border-radius: 50%;
  background: none;
}
input[type='color']::-webkit-color-swatch-wrapper {
  padding: 0;
}
input[type='color']::-webkit-color-swatch {
  border-radius: 50%;
  border-color: var(--bd-color);
}
input[type='checkbox'] {
  width: 18px;
  height: 18px;
}
output {
  min-width: 43px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  color: var(--muted);
}
select {
  color: var(--text-color);
  font: inherit;
  border: 1px solid var(--bd-color);
  border-radius: 9px;
  background: var(--surface);
  padding: 7px 8px;
  min-width: 0;
  width: 53%;
  text-overflow: ellipsis;
}
.section {
  border-top: 1px solid var(--bd-color);
  padding-top: 12px;
  margin-top: 14px;
}
</style>
