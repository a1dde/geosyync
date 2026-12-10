<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageHeader from '@/components/page_header.vue'
import StationResultPanel from '@/components/station_result_panel.vue'
import { read_station_logs, read_station_recent_data } from '@/api/station_client'
import { station_connected, station_connection } from '@/api/station_session'
import {
  station_output_is_console, station_output_title, station_output_value,
  publish_station_output,
} from '@/api/station_output'

const mode = ref<'console' | 'json'>('json')
const lines = ref('200')
const limit = ref('100')
const kind = ref('')
const loading = ref(false)
const rendered_result = computed(() => mode.value === 'console'
  ? (typeof station_output_value.value === 'string' ? station_output_value.value : JSON.stringify(station_output_value.value, null, 2))
  : (typeof station_output_value.value === 'string' ? { output: station_output_value.value } : station_output_value.value))
const error = ref('')

function select_mode(next: 'console' | 'json'): void {
  mode.value = next
  station_output_is_console.value = next === 'console'
}

async function load_console(): Promise<void> {
  const count = Number(lines.value)
  if (!Number.isInteger(count) || count < 1 || count > 1000) { error.value = 'Количество строк: от 1 до 1000.'; return }
  loading.value = true
  error.value = ''
  try {
    const result = await read_station_logs(station_connection.value, count)
    publish_station_output('Журнал станции', result, true)
    select_mode('console')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось получить журнал.'
  } finally { loading.value = false }
}
async function load_json(): Promise<void> {
  const count = Number(limit.value)
  if (!Number.isInteger(count) || count < 1 || count > 1000) { error.value = 'Количество записей: от 1 до 1000.'; return }
  loading.value = true
  error.value = ''
  try {
    const data = await read_station_recent_data(station_connection.value, count, kind.value || undefined)
    publish_station_output(`Последние записи · ${data.count}`, data.records)
    select_mode('json')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось получить JSON-данные.'
  } finally { loading.value = false }
}
onMounted(() => {
  if (station_connected.value && station_output_value.value === null) void load_json()
})
</script>

<template>
  <section>
    <PageHeader title="Вывод станции" />
    <p v-if="!station_connected" class="notice">Подключитесь к станции во вкладке «Узел».</p>
    <template v-else>
      <div class="output-toolbar panel">
        <div class="button-row" role="tablist" aria-label="Режим вывода">
          <button class="btn" :class="{ 'btn-primary': mode === 'console' }" role="tab" :aria-selected="mode === 'console'" @click="select_mode('console')">Консоль</button>
          <button class="btn" :class="{ 'btn-primary': mode === 'json' }" role="tab" :aria-selected="mode === 'json'" @click="select_mode('json')">JSON-таблица</button>
        </div>
        <div v-if="mode === 'console'" class="button-row">
          <label><span class="field-label">Строк</span><input v-model="lines" type="number" min="1" max="1000" class="short-control" /></label>
          <button class="btn" :disabled="loading" @click="load_console">{{ loading ? 'Загрузка…' : 'Обновить журнал' }}</button>
        </div>
        <div v-else class="button-row">
          <label><span class="field-label">Записей</span><input v-model="limit" type="number" min="1" max="1000" class="short-control" /></label>
          <label><span class="field-label">Тип записи</span><select v-model="kind"><option value="">Все</option><option value="tps_observation">TPS observations</option><option value="learn">Learn</option><option value="cycle">Cycle</option></select></label>
          <button class="btn" :disabled="loading" @click="load_json">{{ loading ? 'Загрузка…' : 'Загрузить JSON' }}</button>
        </div>
      </div>
      <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
      <StationResultPanel v-if="station_output_value !== null" :title="station_output_title" :result="rendered_result" :console_output="mode === 'console'" />
      <p v-else class="muted">Нет данных для отображения.</p>
    </template>
  </section>
</template>

<style scoped>
.output-toolbar { display:grid; gap:12px; margin-bottom:14px; }
.output-toolbar label { min-width:100px; }
@media(max-width:600px) { .output-toolbar .button-row { align-items:stretch; flex-wrap:wrap; } }
</style>
