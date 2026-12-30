<script setup lang="ts">
import { computed, useId } from 'vue'

const {
  min = 0,
  max = 100,
  step = 1,
  label,
  unit = ''
} = defineProps<{
  label: string
  min?: number
  max?: number
  step?: number
  unit?: string
}>()
const value = defineModel<number>({ required: true })
const id = useId()
const fill = computed(() => {
  const ratio = (value.value - min) / (max - min)
  return Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) * 100 + '%' : '0%'
})
</script>

<template>
  <div class="range-control">
    <label :for="id">{{ label }}</label>
    <input
      :id="id"
      v-model.number="value"
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :aria-valuetext="value + unit"
      :style="{ '--fill': fill }"
    />
    <output :for="id" aria-hidden="true">{{ value }}{{ unit }}</output>
  </div>
</template>

<style scoped>
.range-control {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 46% minmax(52px, 7ch);
  align-items: center;
  gap: 8px;
  overflow-wrap: anywhere;
}
input {
  width: 100%;
  min-width: 0;
  height: 32px;
  margin: 0;
  border-radius: 8px;
  cursor: pointer;
  accent-color: var(--accent);
}
input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
/* Use the system slider in Windows high contrast themes. */
@media (forced-colors: none) {
  input {
    appearance: none;
    background: transparent;
    --rail: color-mix(in srgb, var(--muted) 27%, transparent);
    --rim: light-dark(white, #354256);
    --ring: 5px;
  }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 4px;
    background: linear-gradient(to right, var(--accent) var(--fill), var(--rail) var(--fill));
  }
  input::-webkit-slider-thumb {
    appearance: none;
    width: 20px;
    height: 20px;
    margin-top: -8px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow:
      inset 0 0 0 var(--ring) var(--rim),
      0 0 0 1px var(--bd-color),
      0 2px 4px rgb(10 26 54 / 18%);
    transition: box-shadow 140ms ease-out;
  }
  input:enabled:is(:hover, :focus-visible) {
    --ring: 3px;
  }
  input:enabled:active {
    --ring: 6px;
  }
}
output {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
input:enabled:is(:hover, :focus-visible) + output {
  color: var(--accent);
}
</style>
