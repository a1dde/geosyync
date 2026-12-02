import { ref, watch } from 'vue'

/** Restore the operator's selection when the same browser tab reloads. */
export function use_session_selection<T extends number | '' | null | number[]>(name: string, initial: T) {
  const key = `geosync.selection.${name}`
  const selection = ref<T>(initial)
  try {
    const saved = sessionStorage.getItem(key)
    if (saved !== null) selection.value = JSON.parse(saved)
  } catch {
    // Selection still works when browser storage is unavailable.
  }
  watch(selection, (value) => {
    try {
      sessionStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Keep the in-memory selection.
    }
  }, { deep: true, flush: 'sync' })
  return selection
}
