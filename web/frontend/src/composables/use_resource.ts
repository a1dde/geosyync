import { ref, shallowRef } from 'vue'

import { ApiError } from '@/api/client'

/** Load something from the backend, keeping is_loading and error state explicit. */
export function use_resource<T>(load: () => Promise<T>, initial: T) {
  const data = shallowRef<T>(initial)
  const error = ref('')
  const is_loading = ref(false)
  const has_loaded = ref(false)
  let request = 0

  async function reload(): Promise<void> {
    const current = ++request
    is_loading.value = true
    error.value = ''
    try {
      const result = await load()
      if (current === request) {
        data.value = result
        has_loaded.value = true
      }
    } catch (cause) {
      if (current === request) {
        error.value = cause instanceof ApiError ? cause.message : 'Нет связи с системой. Повторите попытку.'
      }
    } finally {
      if (current === request) is_loading.value = false
    }
  }

  return { data, error, is_loading, has_loaded, reload }
}
