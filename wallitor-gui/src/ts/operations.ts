import { computed, ref } from 'vue'
const operations = ref(0)
export const uncommittedStyle = ref(false)
export const canRestart = computed(() => !operations.value && !uncommittedStyle.value)
export async function whileBusy<T>(task: () => Promise<T>) {
  operations.value++
  try {
    return await task()
  } finally {
    operations.value--
  }
}
