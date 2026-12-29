<script setup lang="ts">
import { t } from '@/i18n'
import type { wpConfig } from '@/ts/types'
import type { Personalization } from '@/ts/personalization'
import { editableStyle } from '@/ts/properties'
import { RotateCcw, ChevronDown, ChevronRight } from '@lucide/vue'
import RangeControl from './RangeControl.vue'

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
      <RangeControl v-model="style.volume" :label="t('videoVolume')" unit="%" />
      <RangeControl
        v-model="style.speed"
        :label="t('videoSpeed')"
        :min="0.25"
        :max="4"
        :step="0.05"
        unit="×"
      />
      <label>
        {{ t('fitMode') }}
        <select v-model="style.fit">
          <option value="cover">{{ t('fitCover') }}</option>
          <option value="contain">{{ t('fitContain') }}</option>
          <option value="fill">{{ t('fitFill') }}</option>
          <option value="none">{{ t('fitNone') }}</option>
        </select>
        <ChevronDown />
      </label>
    </template>
    <template v-if="config.properties && Object.keys(config.properties).length">
      <h3>{{ t('customParams') }}</h3>
      <template v-for="(property, key) in config.properties" :key="key">
        <RangeControl
          v-if="property.type === 'range'"
          :model-value="Number(style.params[key])"
          :label="property.label"
          :min="property.min"
          :max="property.max"
          :step="property.step"
          @update:model-value="style.params[key] = $event"
        />
        <label v-else>
          <span>{{ property.label }}</span>
          <input v-if="property.type === 'color'" v-model="style.params[key]" type="color" />
          <input
            v-else-if="property.type === 'toggle'"
            v-model="style.params[key]"
            type="checkbox"
            role="switch"
          />
          <template v-else-if="property.type === 'select'">
            <select v-model="style.params[key]">
              <option v-for="value in property.options" :key="value" :value="value">
                {{ value }}
              </option>
            </select>
            <ChevronDown />
          </template>
        </label>
      </template>
    </template>
    <details>
      <summary><ChevronRight />{{ t('framing') }}</summary>
      <RangeControl
        v-for="[key, name, lo, hi, step] in dimensions"
        :key="key"
        v-model="style[key]"
        :label="t(name)"
        :min="lo"
        :max="hi"
        :step="step"
        :unit="key === 'zoom' ? '×' : '%'"
      />
    </details>
    <label>
      {{ t('cursorTrail') }}
      <select v-model="style.trail.kind">
        <option value="off">{{ t('off') }}</option>
        <option value="light">{{ t('lightTrail') }}</option>
        <option value="stars">{{ t('starsTrail') }}</option>
        <option value="fireflies">{{ t('firefliesTrail') }}</option>
        <option v-if="config.info.media_type === 'html'" value="custom">
          {{ t('trailCustom') }}
        </option>
      </select>
      <ChevronDown />
    </label>
    <template v-if="style.trail.kind !== 'off'">
      <label>{{ t('trailColor') }}<input v-model="style.trail.color" type="color" /></label>
      <RangeControl
        v-for="[key, name, lo, hi, step, unit] in trail"
        :key="key"
        v-model="style.trail[key]"
        :label="t(name)"
        :min="lo"
        :max="hi"
        :step="step"
        :unit="unit"
      />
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
details > .range-control {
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
label {
  position: relative;
}
label span {
  max-width: 48%;
  overflow-wrap: anywhere;
}
input,
select {
  margin: 0;
  accent-color: var(--accent);
  transition:
    background-color 150ms,
    border-color 150ms;
}
input:enabled,
select:enabled {
  cursor: pointer;
}
input:disabled,
select:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
input:focus-visible,
select:focus-visible,
summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
select:enabled:hover,
input:enabled:hover {
  border-color: var(--accent);
}
input[type='color'] {
  width: 32px;
  height: 32px;
  padding: 3px;
  border: 1px solid var(--bd-color);
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-edge-glow);
}
input[type='color']::-webkit-color-swatch-wrapper {
  padding: 0;
}
input[type='color']::-webkit-color-swatch {
  border-radius: 50%;
  border-color: var(--bd-color);
}
select {
  color: var(--text-color);
  font: inherit;
  border: 1px solid var(--bd-color);
  border-radius: 9px;
  background: var(--surface);
  padding: 6px 10px;
  min-width: 0;
  width: 53%;
  text-overflow: ellipsis;
}
select + svg {
  display: none;
}
@media (forced-colors: none) {
  select {
    appearance: none;
    padding-right: 30px;
    box-shadow: var(--shadow-edge-glow);
  }
  select + svg {
    display: block;
    position: absolute;
    right: 9px;
    color: var(--muted);
  }
  input[type='checkbox'] {
    appearance: none;
    width: 40px;
    height: 20px;
    border-radius: 10px;
    border: 1px solid var(--muted);
    padding: 3px;
    background: var(--surface);
  }
  input[type='checkbox']::before {
    content: '';
    display: block;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--muted);
    transition: transform 150ms ease-out;
  }
  input[type='checkbox']:checked {
    background: var(--el-color-primary);
    border-color: var(--el-color-primary);
  }
  input[type='checkbox']:checked::before {
    background: white;
    transform: translateX(20px);
  }
}
.section {
  border-top: 1px solid var(--bd-color);
  padding-top: 12px;
  margin-top: 14px;
}
</style>
