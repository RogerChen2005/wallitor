<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import type { wpConfig } from '@/ts/types'
import { drawsCustomTrail, type Personalization } from '@/ts/personalization'
import { editableStyle } from '@/ts/properties'
import { RotateCcw, ChevronDown, ChevronRight } from '@lucide/vue'
import { ElOption, ElSelect, ElSwitch } from 'element-plus'
import RangeControl from './RangeControl.vue'

defineProps<{ config: wpConfig; disabled?: boolean }>()
const style = defineModel<Required<Personalization>>({ required: true })
const customPointer = computed(() => drawsCustomTrail(style.value.trail))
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
      <div class="choice">
        <span>{{ t('fitMode') }}</span>
        <ElSelect
          v-model="style.fit"
          :aria-label="t('fitMode')"
          :disabled="disabled"
          :suffix-icon="ChevronDown"
        >
          <ElOption value="cover" :label="t('fitCover')" />
          <ElOption value="contain" :label="t('fitContain')" />
          <ElOption value="fill" :label="t('fitFill')" />
          <ElOption value="none" :label="t('fitNone')" />
        </ElSelect>
      </div>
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
        <div v-else-if="property.type === 'select'" class="choice">
          <span>{{ property.label }}</span>
          <ElSelect
            v-model="style.params[key]"
            :aria-label="property.label"
            :disabled="disabled"
            :suffix-icon="ChevronDown"
          >
            <ElOption
              v-for="value in property.options"
              :key="value"
              :value="value"
              :label="value"
            />
          </ElSelect>
        </div>
        <label v-else>
          <span>{{ property.label }}</span>
          <input v-if="property.type === 'color'" v-model="style.params[key]" type="color" />
          <input
            v-else-if="property.type === 'toggle'"
            v-model="style.params[key]"
            type="checkbox"
            role="switch"
          />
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
    <div class="choice">
      <span>{{ t('iconsMode') }}</span>
      <ElSelect
        v-model="style.icon_mode"
        :aria-label="t('iconsMode')"
        :disabled="disabled"
        :suffix-icon="ChevronDown"
      >
        <ElOption value="off" :label="t('off')" />
        <ElOption value="dim" :label="t('dimIcons')" />
        <ElOption
          v-if="config.info.media_type === 'html'"
          value="custom"
          :label="t('layoutCustom')"
        />
      </ElSelect>
    </div>
    <p v-if="style.icon_mode !== 'off'" class="hint">
      {{ t(style.icon_mode === 'dim' ? 'dimHint' : 'layoutHintCustom') }}
    </p>
    <div v-if="config.info.media_type === 'html'" class="choice">
      <span>{{ t('syncScreens') }}</span>
      <ElSwitch v-model="style.sync_displays" :aria-label="t('syncScreens')" :disabled="disabled" />
    </div>
    <p v-if="style.sync_displays" class="hint">{{ t('syncScreensHint') }}</p>
    <template v-if="config.info.media_type === 'html'">
      <div class="choice pointer">
        <span>{{ t('allowPointer') }}</span>
        <ElSwitch
          :model-value="customPointer || style.pointer"
          :aria-label="t('allowPointer')"
          :disabled="disabled || customPointer"
          @update:model-value="style.pointer = $event === true"
        />
      </div>
      <p class="hint">{{ t(customPointer ? 'customPointerHint' : 'pointerHint') }}</p>
    </template>
    <div class="choice">
      <span>{{ t('cursorTrail') }}</span>
      <ElSelect
        v-model="style.trail.kind"
        :aria-label="t('cursorTrail')"
        :disabled="disabled"
        :suffix-icon="ChevronDown"
      >
        <ElOption value="off" :label="t('off')" />
        <ElOption value="light" :label="t('lightTrail')" />
        <ElOption value="stars" :label="t('starsTrail')" />
        <ElOption value="fireflies" :label="t('firefliesTrail')" />
        <ElOption
          v-if="config.info.media_type === 'html'"
          value="custom"
          :label="t('trailCustom')"
        />
      </ElSelect>
    </div>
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
.hint {
  color: var(--muted);
  line-height: 1.5;
  font-size: 12px;
  margin: 0;
}
.effects {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  min-width: 0;
  font-size: 13px;
}
.section,
.choice,
label,
summary {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 32px;
}
.section,
.choice,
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
.choice .el-select {
  flex: 0 0 53%;
  min-width: 0;
}
.choice > span,
label > span {
  max-width: 48%;
  overflow-wrap: anywhere;
}
.choice.pointer > span {
  max-width: none;
}
input {
  margin: 0;
  accent-color: var(--accent);
  transition:
    background-color 150ms,
    border-color 150ms;
}
input:enabled {
  cursor: pointer;
}
input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
input:focus-visible,
summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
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
@media (forced-colors: none) {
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
