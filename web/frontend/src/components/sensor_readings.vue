<script setup lang="ts">
import { ref } from 'vue'

import { ApiError, api } from '@/api/client'
import { format_channel_label } from '@/domain/operator_text'

const props = defineProps<{ sensor_id: number }>()
const rows = ref<Awaited<ReturnType<typeof api.sensor_readings>>>([])
const is_loading = ref(false)
const error = ref('')
const has_older = ref(false)
const format = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'medium' })

async function load(before?: number): Promise<void> {
  if (is_loading.value) return
  is_loading.value = true
  error.value = ''
  try {
    const page = await api.sensor_readings(props.sensor_id, before)
    if (before === undefined || page.length) rows.value = page
    has_older.value = page.length === 20
  } catch (cause) {
    error.value = cause instanceof ApiError ? cause.message : 'Не удалось загрузить показания.'
  } finally {
    is_loading.value = false
  }
}
</script>

<template>
  <details class="sensor-history" @toggle="($event.target as HTMLDetailsElement).open && load()">
    <summary>История опроса</summary>
    <p v-if="error" class="notice notice-error">{{ error }}</p>
    <p v-else-if="!rows.length">{{ is_loading ? 'Загружаем…' : 'Сохранённых показаний пока нет.' }}</p>
    <ul v-else>
      <li v-for="row in rows" :key="row.id">
        <time :datetime="row.measured_at">{{ format.format(new Date(row.measured_at)) }}</time>
        <div>{{ Object.entries(row.values).map(([key, value]) => `${format_channel_label(key)}: ${value}`).join(' · ') }}</div>
      </li>
    </ul>
    <div class="button-row">
      <button class="btn" :disabled="is_loading" @click="load()">Последние</button>
      <button v-if="has_older" class="btn" :disabled="is_loading" @click="load(rows.at(-1)?.id)">Раньше</button>
    </div>
  </details>
</template>

<style scoped>
.sensor-history { margin-top: 12px; overflow-wrap: anywhere; }
summary { cursor: pointer; font-weight: 600; }
ul { list-style: none; padding: 0; margin-block: 8px; }
li { border-block-end: 1px solid var(--border); padding: 6px 0; }
time { font-size: 12px; color: var(--text-secondary); }
</style>
