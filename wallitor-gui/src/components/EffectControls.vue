<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import type { wpConfig } from '@/ts/types'
import { drawsCustomTrail, type Personalization } from '@/ts/personalization'
import { resetEffects } from '@/ts/properties'
import { RotateCcw, ChevronDown, ChevronRight, Info } from '@lucide/vue'
import { ElOption, ElSelect, ElSwitch, ElTooltip } from 'element-plus'
import RangeControl from './RangeControl.vue'

defineProps<{ config: wpConfig; disabled?: boolean }>()
const style = defineModel<Required<Personalization>>({ required: true })
const customPointer = computed(() => drawsCustomTrail(style.value.trail))
const iconHint = computed(() => {
  if (style.value.icon_mode === 'off') return ''
  return t(style.value.icon_mode === 'dim' ? 'dimHint' : 'layoutHintCustom')
})
const interactions = computed(
  () =>
    [
      { key: 'sync_displays', label: t('syncScreens'), hint: t('syncScreensHint'), locked: false },
      {
        key: 'pointer',
        label: t('allowPointer'),
        hint: t(customPointer.value ? 'customPointerHint' : 'pointerHint'),
        locked: customPointer.value
      }
    ] as const
)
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
        @click="style = resetEffects(config, style)"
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
    <details class="properties">
      <summary><ChevronRight />{{ t('wallpaperProperties') }}</summary>
      <div class="property-list">
        <div class="choice">
          <ElTooltip
            :content="iconHint"
            :disabled="!iconHint"
            placement="top-start"
            popper-class="property-hint"
          >
            <span :tabindex="iconHint ? 0 : undefined"
              >{{ t('iconsMode') }} <Info v-if="iconHint" :size="14"
            /></span>
          </ElTooltip>
          <ElSelect
            v-model="style.icon_mode"
            :aria-label="t('iconsMode')"
            :aria-description="iconHint"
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

        <template v-if="config.info.media_type === 'html'">
          <div v-for="property in interactions" :key="property.key" class="choice">
            <ElTooltip :content="property.hint" placement="top-start" popper-class="property-hint">
              <span tabindex="0">{{ property.label }} <Info :size="14" /></span>
            </ElTooltip>
            <ElSwitch
              :model-value="property.locked || style[property.key]"
              :aria-label="property.label"
              :aria-description="property.hint"
              :disabled="disabled || property.locked"
              @update:model-value="style[property.key] = $event === true"
            />
          </div>
        </template>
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
          <div v-else-if="property.type === 'toggle'" class="choice">
            <span>{{ property.label }}</span>
            <ElSwitch
              :model-value="style.params[key] === true"
              :aria-label="property.label"
              :disabled="disabled"
              @update:model-value="style.params[key] = $event === true"
            />
          </div>
          <label v-else-if="property.type === 'color'">
            <span>{{ property.label }}</span>
            <input v-model="style.params[key]" type="color" />
          </label>
        </template>
      </div>
    </details>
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
:global(.property-hint) {
  max-width: min(280px, 75vw);
  line-height: 1.55;
}
.property-list .choice > span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.property-list .choice > span svg {
  color: var(--muted);
  flex: none;
}
.property-list,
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
.choice > span:focus-visible,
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
.section {
  border-top: 1px solid var(--bd-color);
  padding-top: 12px;
  margin-top: 14px;
}
</style>
