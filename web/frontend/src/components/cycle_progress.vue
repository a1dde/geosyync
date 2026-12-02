<script setup lang="ts">
/**
 * Progress and operator control of the cycle running on the field box.
 *
 * Polls the backend while the app is open, so a cycle started by Run or by the
 * scheduler shows up on every screen. Hidden when nothing runs.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import type { CycleProgress } from '@/api/types'

const props = defineProps<{ settled?: boolean }>()
const emit = defineEmits<{ unavailable: []; active: [running: boolean] }>()

let poll_version = 0
const POLL_MS = 2000
const progress = ref<CycleProgress | null>(null)
const error = ref('')
const is_pending = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

const percent = computed(() => {
  const current_progress = progress.value
  return current_progress && current_progress.total > 0 ? Math.min(100, Math.round((100 * current_progress.done) / current_progress.total)) : 0
})

async function poll(): Promise<void> {
  if (is_pending.value) return
  clearTimeout(timer)
  const version = ++poll_version
  try {
    const next = await api.cycle_progress()
    if (version !== poll_version) return
    progress.value = next
    timer = setTimeout(() => void poll(), POLL_MS)
  } catch {
    if (version !== poll_version) return
    progress.value = null
    emit('unavailable')
  }
}

async function send(action: 'pause' | 'resume' | 'skip' | 'cancel' | 'retry'): Promise<void> {
  if (is_pending.value) return
  is_pending.value = true
  clearTimeout(timer)
  const version = ++poll_version
  error.value = ''
  try {
    const next = await api.cycle_control(action)
    if (version === poll_version) progress.value = next
  } catch (cause) {
    error.value = cause instanceof ApiError ? cause.message : 'Не удалось выполнить команду.'
  } finally {
    is_pending.value = false
    if (version === poll_version) timer = setTimeout(() => void poll(), POLL_MS)
  }
}

watch(progress, (current) => {
  if (current) emit('active', current.running)
})

watch(() => props.settled, (settled) => {
  if (!settled) return
  progress.value = null
  void poll()
})

onMounted(() => void poll())
onBeforeUnmount(() => {
  poll_version++
  clearTimeout(timer)
})
</script>

<template>
  <section v-if="progress?.running" class="cycle panel" aria-live="polite">
    <div class="head">
      <strong>{{ progress.cancel_requested ? 'Останавливаем обход…' : progress.paused ? 'Пауза до следующего пункта' : 'Идёт обход' }}</strong>
      <span>{{ progress.done }} / {{ progress.total }}</span>
      <span v-if="progress.current" class="hint">· {{ progress.current }}</span>
    </div>
    <div class="bar" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100">
      <span :style="{ width: `${percent}%` }"></span>
    </div>
    <p v-if="progress.failed.length" class="hint">Не измерены: {{ progress.failed.join(', ') }}</p>
    <p v-if="progress.skipped.length" class="hint">Пропущены: {{ progress.skipped.join(', ') }}</p>
    <p v-if="error" class="notice notice-error">{{ error }}</p>
    <div class="actions">
      <button class="btn" :disabled="is_pending || progress.paused || progress.cancel_requested" @click="send('pause')">Пауза</button>
      <button class="btn" :disabled="is_pending || !progress.paused || progress.cancel_requested" @click="send('resume')">Продолжить</button>
      <button class="btn" :disabled="is_pending || progress.cancel_requested" @click="send('cancel')">Остановить</button>
      <button class="btn" :disabled="is_pending || progress.cancel_requested" @click="send('skip')">Пропустить пункт</button>
      <button class="btn" :disabled="is_pending || progress.cancel_requested || !progress.failed.length || progress.retry_requested"
              @click="send('retry')">Повторить неудачные</button>
    </div>
  </section>
</template>

<style scoped>
.cycle { margin-bottom: 16px; padding: 12px 16px; }
.head { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; }
.bar { height: 6px; border-radius: 3px; background: var(--border, #d8dde3); margin: 8px 0; overflow: hidden; }
.bar span { display: block; height: 100%; background: var(--accent, #1d5fd1); transition: width .3s; }
</style>
