<script setup lang="ts">
import { onMounted, ref } from 'vue'
import PageHeader from '@/components/page_header.vue'
import JsonTreeViewer from '@/components/json_tree_viewer.vue'
import StationMaintenancePanel from '@/components/station_maintenance_panel.vue'
import { download_station_export, read_station_recent_data, type StationRecord } from '@/api/station_client'
import { station_connected, station_connection } from '@/api/station_session'

const kind = ref('tps_observation')
const limit = ref('100')
const records = ref<StationRecord[]>([])
const loading = ref(false)
const downloading = ref(false)
const error = ref('')
const message = ref('')

async function load(): Promise<void> {
  if (!station_connected.value) return
  const count = Number(limit.value)
  if (!Number.isInteger(count) || count < 1 || count > 1000) {
    error.value = 'Количество записей должно быть от 1 до 1000.'
    return
  }
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await read_station_recent_data(station_connection.value, count, kind.value || undefined)
    records.value = result.records
    message.value = `Получено записей: ${result.count}.`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось получить данные станции.'
  } finally { loading.value = false }
}

async function export_data(): Promise<void> {
  if (!station_connected.value || downloading.value) return
  downloading.value = true
  error.value = ''
  message.value = ''
  try {
    message.value = await download_station_export(station_connection.value)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось скачать архив.'
  } finally { downloading.value = false }
}

function record_label(record: StationRecord): string {
  return String(record.point_name ?? record.point_id ?? record.sensor_name ?? record.sensor_id ?? record.cycle_id ?? record.kind ?? 'Запись')
}
function record_time(record: StationRecord): string {
  return String(record.recorded_at ?? record.observed_at ?? '—')
}
onMounted(() => { void load() })
</script>

<template>
  <section>
    <PageHeader title="Данные станции" />
    <p v-if="!station_connected" class="notice">Подключитесь к станции во вкладке «Узел».</p>
    <template v-else>
      <section class="panel data-help">
        <h2>TPS observation и Cycle</h2>
        <p><strong>TPS observation</strong> — отдельная запись результата измерения точки тахеометром.</p>
        <p><strong>Cycle</strong> — запись одного запуска цикла. Запуск может включать несколько TPS observations, связанных с ним идентификатором запуска.</p>
        <p class="muted">Поэтому измерения и итоговые записи циклов отображаются раздельно.</p>
      </section>
      <section class="panel data-tools">
        <h2>Последние записи</h2>
        <div class="button-row">
          <label><span class="field-label">Тип записи</span><select v-model="kind"><option value="tps_observation">TPS observations</option><option value="cycle">Cycles</option><option value="learn">Learn</option><option value="">Все записи</option></select></label>
          <label><span class="field-label">Количество</span><input v-model="limit" type="number" min="1" max="1000" class="short-control" /></label>
          <button class="btn btn-primary" :disabled="loading" @click="load">{{ loading ? 'Загрузка…' : 'Загрузить' }}</button>
        </div>
        <div v-if="records.length" class="record-list">
          <article v-for="(record, index) in records" :key="String(record.event_id ?? index)" class="record-row">
            <div><strong>{{ record_label(record) }}</strong><small>{{ record.kind || '—' }} · {{ record_time(record) }}</small></div>
            <span :class="record.ok === false ? 'status-offline' : 'status-online'">{{ record.ok === false ? 'Ошибка' : 'Запись' }}</span>
            <details><summary>Подробности</summary><JsonTreeViewer :value="record" /></details>
          </article>
        </div>
        <p v-else-if="!loading" class="muted">Записей нет или они ещё не загружены.</p>
      </section>
      <StationMaintenancePanel />
      <section class="panel export-panel">
        <div><h2>Архив данных</h2><p class="muted">Полный ZIP-экспорт данных и служебной информации станции.</p></div>
        <button class="btn btn-primary" :disabled="downloading" @click="export_data">{{ downloading ? 'Подготовка скачивания…' : 'Скачать ZIP-архив' }}</button>
      </section>
      <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
      <p v-else-if="message" class="notice" role="status">{{ message }}</p>
    </template>
  </section>
</template>

<style scoped>
.data-help,.data-tools,.export-panel { margin-bottom:16px; padding:20px; }
.data-help h2,.data-tools h2,.export-panel h2 { margin-bottom:10px; }
.data-help p { margin:6px 0; }
.record-list { display:grid; gap:8px; margin-top:14px; }
.record-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:8px 12px; padding:14px; border:1px solid var(--border); border-radius:11px; background:#fbfdff; }
.record-row div { display:grid; gap:4px; min-width:0; }
.record-row small { color:var(--text-secondary); overflow-wrap:anywhere; }
.record-row details { grid-column:1/-1; }
.record-row pre { max-height:320px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; }
.export-panel { display:flex; align-items:center; justify-content:space-between; gap:14px; border:1px solid #dfe9ef; background:linear-gradient(135deg,#ffffff,#f4fbfb); }
@media(max-width:600px) { .export-panel { align-items:stretch; flex-direction:column; } }
</style>
