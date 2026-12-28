<template>
  <dialog ref="panel" @click.self="close" @contextmenu.prevent="close" @close="emit('close')">
    <div class="choices"><slot /></div>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

const props = defineProps<{ x: number; y: number }>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLDialogElement>()

onMounted(() => {
  const menu = panel.value!
  menu.showModal()
  menu.style.left = `${Math.min(props.x, innerWidth - menu.offsetWidth - 8)}px`
  menu.style.top = `${Math.min(props.y, innerHeight - menu.offsetHeight - 8)}px`
})

function close() {
  panel.value?.close()
}
</script>

<style scoped>
dialog {
  margin: 0;
  padding: 0;
  color: var(--text-color);
  background: var(--panel);
  border: 1px solid var(--bd-color);
  border-radius: 12px;
  box-shadow: var(--shadow);
  backdrop-filter: blur(16px);
}

dialog::backdrop {
  background: none;
}

.choices {
  display: grid;
  gap: 2px;
  padding: 5px;
  min-width: 120px;
}
</style>
