import { readonly, ref } from 'vue'

/** Only one request may occupy an instrument at a time. */
const is_running = ref(false)

export function use_instrument_action() {
  async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (is_running.value) return undefined
    is_running.value = true
    try {
      return await action()
    } finally {
      is_running.value = false
    }
  }

  return { is_running: readonly(is_running), run }
}
