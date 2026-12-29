<script setup lang="ts">
import { t } from '@/i18n'
import type { wpConfig } from '@/ts/types'
import type { Personalization } from '@/ts/personalization'
import { editableStyle } from '@/ts/properties'
import { RotateCcw, ChevronsUpDown } from '@lucide/vue'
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
    <div class="row section">
      <strong>{{ t('personalize') }}</strong>
      <button
        class="restore"
        type="button"
        :aria-label="t('resetStyle')"
        :title="t('resetStyle')"
        @click="style = editableStyle(config, true)"
      >
        <RotateCcw :size="15" />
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
      <summary><ChevronsUpDown :size="14" />{{ t('framing') }}</summary>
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
  gap: 8px;
  min-width: 0;
  font-size: 13px;
}
.row,
label,
summary {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 28px;
}
.row,
label {
  justify-content: space-between;
}
summary,
.restore {
  cursor: pointer;
  color: var(--accent);
}
h3 {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--muted);
}
strong {
  font-size: 15px;
}
label span {
  max-width: 48%;
  overflow-wrap: anywhere;
}
input,
select {
  accent-color: #2475d3;
}
input[type='range'] {
  min-width: 44px;
  max-width: 142px;
  flex: 1;
  margin: 0 0 0 auto;
}
input[type='color'] {
  width: 42px;
  padding: 0;
  border: 0;
  background: none;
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
  border-radius: 7px;
  background: var(--panel);
  padding: 5px 8px;
  width: 48%;
}
.section {
  border-top: 1px solid var(--bd-color);
  padding-top: 10px;
  margin-top: 10px;
}
</style>
