<script setup lang="ts">
import { ref } from 'vue'
import { ElButton, ElInput, ElMessage } from 'element-plus'
import { FolderOpen, X } from '@lucide/vue'
import { open } from '@tauri-apps/plugin-dialog'
import { errorMessage, t } from '@/i18n'
import { useWallpaperStore } from '@/store'

const props = defineProps<{ disabled: boolean }>()
const saving = defineModel<boolean>('saving', { required: true })
const store = useWallpaperStore()
const program = ref('')

async function change(name: string, ignore: boolean) {
  if (props.disabled || saving.value) return
  saving.value = true
  try {
    await store.setPauseException(name, ignore)
    if (ignore) program.value = ''
    ElMessage.success(t('settingsSaved'))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    saving.value = false
  }
}

async function browse() {
  try {
    const selected = await open({
      title: t('browseProgram'),
      filters: [{ name: 'Windows', extensions: ['exe'] }]
    })
    if (selected) await change(selected.split(/[\\/]/).pop()!, true)
  } catch (error) {
    ElMessage.error(errorMessage(error))
  }
}
</script>

<template>
  <div class="exceptions">
    <h3>{{ t('exceptions') }}</h3>
    <p>{{ t('exceptionsHint') }}</p>
    <form v-if="store.supportsExceptions" @submit.prevent="change(program, true)">
      <ElInput
        v-model="program"
        :aria-label="t('programName')"
        :placeholder="t('programName')"
        :disabled="disabled"
        clearable
      />
      <ElButton native-type="submit" :disabled="disabled || !program.trim()">{{
        t('addProgram')
      }}</ElButton>
      <ElButton :disabled="disabled" :icon="FolderOpen" @click="browse">{{
        t('browseProgram')
      }}</ElButton>
    </form>
    <p v-else class="warning">{{ t('incompatible') }}</p>
    <ul v-if="store.settings.pause_exceptions.length">
      <li v-for="name in store.settings.pause_exceptions" :key="name">
        <span>{{ name }}</span>
        <button
          :disabled="disabled"
          :aria-label="t('unignoreName', { name })"
          :title="t('unignoreName', { name })"
          @click="change(name, false)"
        >
          <X :size="14" />
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.exceptions {
  width: 100%;
  min-width: 0;
}
h3 {
  font-size: 15px;
  margin: 0 0 4px;
  font-weight: 600;
}
p {
  color: var(--muted);
  font-size: 13px;
}
.warning {
  color: var(--danger);
}
form,
ul,
li,
button {
  display: flex;
  align-items: center;
}
form,
ul {
  gap: 8px;
  margin: 10px 0 0;
  padding: 0;
}
form .el-button {
  margin: 0;
}
ul {
  flex-wrap: wrap;
  list-style: none;
}
li {
  padding: 2px 3px 2px 10px;
  gap: 4px;
  border-radius: 7px;
  background: var(--bg-hover-fill);
  font-size: 13px;
  overflow-wrap: anywhere;
}
button {
  color: var(--muted);
  border-radius: 5px;
  padding: 5px;
}
button:enabled:hover {
  color: var(--danger);
  background: var(--surface);
}
</style>
