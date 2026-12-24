<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageHeader from '@/components/page_header.vue'
import { read_station_config_section, read_station_status } from '@/api/station_client'
import { station_connected, station_connection, station_name, restore_station_session } from '@/api/station_session'

const readiness_points = ref<Record<string, unknown>[]>([])
const readiness_cycles = ref<Record<string, unknown>[]>([])
const readiness_setups = ref<Record<string, unknown>[]>([])
const readiness_loading = ref(false)
const setup_confirmed = ref(false)
const final_ready_confirmed = ref(false)
const readiness_error = ref('')
const readiness_station_id = ref('')

function readiness_storage_key(suffix: string): string {
  const station_id = String(readiness_station_id.value || station_name.value || station_connection.value.base_url || 'station')
  return `geosync-readiness:${station_id}:${suffix}`
}
function load_readiness_confirmations(): void {
  try {
    setup_confirmed.value = localStorage.getItem(readiness_storage_key('setup')) === 'true'
    final_ready_confirmed.value = localStorage.getItem(readiness_storage_key('ready')) === 'true'
  } catch {
    setup_confirmed.value = false
    final_ready_confirmed.value = false
  }
}
function set_setup_confirmed(value: boolean): void {
  setup_confirmed.value = value
  if (!value) final_ready_confirmed.value = false
  try { localStorage.setItem(readiness_storage_key('setup'), String(value)) } catch { /* keep in memory */ }
  if (!value) {
    try { localStorage.setItem(readiness_storage_key('ready'), 'false') } catch { /* ignore */ }
  }
}
function set_final_ready_confirmed(value: boolean): void {
  final_ready_confirmed.value = value
  try { localStorage.setItem(readiness_storage_key('ready'), String(value)) } catch { /* keep in memory */ }
}
function point_is_learned(point: Record<string, unknown>): boolean {
  const faces = point.learned_faces
  if (!faces || typeof faces !== 'object' || Array.isArray(faces)) return false
  return Object.values(faces as Record<string, unknown>).some((face) => {
    if (!face || typeof face !== 'object' || Array.isArray(face)) return false
    const value = face as Record<string, unknown>
    return value.hz_rad !== null && value.hz_rad !== undefined && value.v_rad !== null && value.v_rad !== undefined
      && Number.isFinite(Number(value.hz_rad)) && Number.isFinite(Number(value.v_rad))
  })
}
const all_points_learned = computed(() => readiness_points.value.length > 0 && readiness_points.value.every(point_is_learned))
const has_enabled_cycle = computed(() => readiness_cycles.value.some(cycle => cycle.enabled === true))
const readiness_complete = computed(() => all_points_learned.value && has_enabled_cycle.value && setup_confirmed.value)

async function refresh_readiness(): Promise<void> {
  if (!station_connected.value) return
  readiness_loading.value = true
  readiness_error.value = ''
  try {
    const [status, points, cycles, setups] = await Promise.all([
      read_station_status(station_connection.value),
      read_station_config_section(station_connection.value, 'points'),
      read_station_config_section(station_connection.value, 'cycles'),
      read_station_config_section(station_connection.value, 'setups'),
    ])
    readiness_station_id.value = String(status.station_id ?? '')
    readiness_points.value = Array.isArray(points) ? points as Record<string, unknown>[] : []
    readiness_cycles.value = Array.isArray(cycles) ? cycles as Record<string, unknown>[] : []
    readiness_setups.value = Array.isArray(setups) ? setups as Record<string, unknown>[]
      : setups && typeof setups === 'object' ? Object.entries(setups as Record<string, unknown>).map(([id, value]) => ({
          id, ...(value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}),
        })) : []
    load_readiness_confirmations()
    if (!readiness_complete.value) set_final_ready_confirmed(false)
  } catch (cause) {
    readiness_error.value = cause instanceof Error ? cause.message : 'Не удалось проверить задачи подготовки станции.'
  } finally { readiness_loading.value = false }
}
onMounted(async () => {
  await restore_station_session()
  await refresh_readiness()
})
</script>

<template>
  <section>
    <PageHeader title="Подготовка станции">
      <template #actions>
        <button class="btn" type="button" :disabled="readiness_loading || !station_connected" @click="refresh_readiness">
          {{ readiness_loading ? 'Проверка…' : 'Обновить задачи' }}
        </button>
      </template>
    </PageHeader>
    <section v-if="!station_connected" class="panel notice">Сначала подключитесь к станции в разделе «Узел».</section>
    <section v-else class="panel readiness-panel">
      <p class="muted">Перед началом измерений проверьте все пункты и вручную подтвердите готовность.</p>
      <div class="readiness-list">
        <div class="readiness-item">
          <span class="readiness-state" :class="all_points_learned ? 'is-done' : 'is-pending'">{{ all_points_learned ? '✓' : '!' }}</span>
          <div><strong>Все точки изучены</strong><small>{{ readiness_points.length ? `${readiness_points.filter(point_is_learned).length} из ${readiness_points.length} точек имеют сохранённые Learn-углы` : 'Точки ещё не созданы' }}</small></div>
        </div>
        <div class="readiness-item">
          <span class="readiness-state" :class="has_enabled_cycle ? 'is-done' : 'is-pending'">{{ has_enabled_cycle ? '✓' : '!' }}</span>
          <div><strong>Хотя бы один цикл создан и включён</strong><small>{{ readiness_cycles.filter(cycle => cycle.enabled === true).length }} включённых из {{ readiness_cycles.length }} созданных циклов</small></div>
        </div>
        <label class="readiness-item readiness-manual">
          <input type="checkbox" :checked="setup_confirmed" @change="set_setup_confirmed(($event.target as HTMLInputElement).checked)" />
          <div><strong>Setup настроен</strong><small>Проверьте координаты стояния, высоту инструмента, ориентирование и привязку точек. Затем подтвердите выполнение.</small></div>
        </label>
        <div class="readiness-item readiness-final" :class="{ 'readiness-final-done': final_ready_confirmed }">
          <span class="readiness-state" :class="final_ready_confirmed ? 'is-done' : 'is-pending'">{{ final_ready_confirmed ? '✓' : '○' }}</span>
          <div><strong>Подтверждение готовности</strong><small>{{ readiness_complete ? 'Все обязательные пункты выполнены. Подтвердите, что станция готова к работе.' : 'Сначала изучите все точки, включите хотя бы один цикл и подтвердите настройку Setup.' }}</small></div>
          <button class="btn btn-primary" type="button" :disabled="!readiness_complete" @click="set_final_ready_confirmed(!final_ready_confirmed)">{{ final_ready_confirmed ? 'Отменить подтверждение' : 'Всё готово' }}</button>
        </div>
      </div>
      <p v-if="readiness_setups.length === 0" class="notice">В конфигурации пока не найдено ни одного Setup. Создайте и настройте стояние перед подтверждением готовности.</p>
      <p v-else class="muted">Настроенных записей Setup: {{ readiness_setups.length }}. Сам факт наличия Setup не заменяет ручную проверку параметров.</p>
      <p v-if="readiness_error" class="notice notice-error" role="alert">{{ readiness_error }}</p>
    </section>
  </section>
</template>

<style scoped>
.readiness-panel { max-width: 920px; padding: 22px; }
.readiness-list { display:grid; gap:9px; margin-top:16px; }
.readiness-item { display:flex; align-items:center; gap:12px; min-width:0; padding:12px; border:1px solid var(--border); border-radius:10px; background:var(--surface); }
.readiness-item > div { display:grid; gap:3px; min-width:0; flex:1; }
.readiness-item small { color:var(--text-secondary); line-height:1.45; }
.readiness-state { display:grid; place-items:center; width:27px; height:27px; flex:0 0 27px; border-radius:50%; font-weight:800; }
.readiness-state.is-done { color:#176b3a; background:#e2f5e9; }
.readiness-state.is-pending { color:#8a5a13; background:#fff1d7; }
.readiness-manual { cursor:pointer; }
.readiness-manual input { width:18px; height:18px; flex:0 0 18px; margin:0; }
.readiness-final { flex-wrap:wrap; background:var(--surface-subtle); }
.readiness-final-done { border-color:var(--success,#16834a); }
@media(max-width:600px) { .readiness-final .btn { width:100%; } }
</style>
