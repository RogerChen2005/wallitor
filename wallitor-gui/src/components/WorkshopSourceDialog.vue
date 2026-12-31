<script setup lang="ts">
import { ref } from 'vue'
import { ElButton, ElDialog, ElInput, ElMessage } from 'element-plus'
import { X } from '@lucide/vue'
import { errorMessage, t } from '@/i18n'
import { officialWorkshop, saveWorkshopSource } from '@/ts/workshop'
import { whileBusy } from '@/ts/operations'

const { current } = defineProps<{ current: string }>()
const emit = defineEmits<{ close: []; saved: [baseUrl: string] }>()
const address = ref(current)
const failure = ref('')
const saving = ref(false)

function restore() {
  address.value = officialWorkshop
  failure.value = ''
}

async function save() {
  if (saving.value) return
  saving.value = true
  failure.value = ''
  try {
    const source = await whileBusy(() => saveWorkshopSource(address.value, current))
    ElMessage.success(t(source === current ? 'settingsSaved' : 'workshopSwitched'))
    emit('saved', source)
  } catch (error) {
    failure.value = errorMessage(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ElDialog
    :model-value="true"
    class="wallitor-dialog"
    align-center
    :title="t('workshopSourceTitle')"
    :close-icon="X"
    :show-close="!saving"
    :close-on-click-modal="!saving"
    :close-on-press-escape="!saving"
    @close="emit('close')"
  >
    <form @submit.prevent="save">
      <label for="source-url">{{ t('workshopSourceUrl') }}</label>
      <ElInput
        v-model="address"
        id="source-url"
        :placeholder="officialWorkshop"
        autocomplete="off"
        spellcheck="false"
        clearable
        autofocus
        :disabled="saving"
        aria-describedby="source-hint"
        @input="failure = ''"
      />
      <small id="source-hint">{{ t('workshopSourceHint') }}</small>
      <p>{{ t('workshopSourceTrust') }}</p>
      <p v-if="failure" role="alert">{{ failure }}</p>
      <footer>
        <ElButton text :disabled="saving" @click="restore">{{ t('workshopRestore') }}</ElButton>
        <ElButton :disabled="saving" @click="emit('close')">{{ t('cancel') }}</ElButton>
        <ElButton type="primary" native-type="submit" :loading="saving">{{ t('save') }}</ElButton>
      </footer>
    </form>
  </ElDialog>
</template>

<style scoped>
form {
  display: grid;
  gap: 9px;
}
label {
  color: var(--text-color);
  font-weight: 600;
}
p,
small {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.5;
}
p {
  margin-top: 6px;
}
p[role='alert'] {
  color: var(--danger);
}
footer {
  margin-top: 12px;
  display: flex;
  align-items: center;
}
footer button:first-child {
  margin-right: auto;
  color: var(--accent);
}
</style>
