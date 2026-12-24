<script setup lang="ts">
import { onMounted, ref } from 'vue'
import PageHeader from '@/components/page_header.vue'
import SystemInfoPanel from '@/components/system_info_panel.vue'
import {
  discover_local_stations, discover_station, read_station_status, read_station_system, save_station_connection,
  type DiscoveredStation, type StationConnection,
} from '@/api/station_client'
import {
  activate_station_session, deactivate_station_session, station_connection,
  station_connected, station_name, station_session_error, restore_station_session,
} from '@/api/station_session'

const draft = ref<StationConnection>({ base_url: '', token: '' })
const has_native_bridge = Boolean(window.GeosyncStationBridge)
const stations = ref<DiscoveredStation[]>([])
const status = ref<Record<string, unknown> | null>(null)
const system = ref<Record<string, unknown> | null>(null)
const error = ref('')
const loading = ref(false)
const scanning = ref(false)
const notice = ref('')
const selected_station = ref<DiscoveredStation | null>(null)
const discovery_supported = has_native_bridge
async function scan(): Promise<void> {
  scanning.value = true
  error.value = ''
  notice.value = ''
  stations.value = []
  selected_station.value = null
  try {
    const found = await discover_local_stations()
    // mDNS only discovers network endpoints; it never authenticates a station.
    stations.value = found
    if (stations.value.length === 1) select_station(stations.value[0]!)
    else if (stations.value.length === 0) notice.value = 'Станции GEOSYNC не найдены. Убедитесь, что телефон подключён к Wi-Fi станции.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось найти станции.'
  } finally { scanning.value = false }
}

function select_station(station: DiscoveredStation): void {
  selected_station.value = station
  draft.value.base_url = station.base_url
  draft.value.token = ''
}

async function connect(): Promise<void> {
  if (loading.value) return
  loading.value = true
  error.value = ''
  notice.value = ''
  try {
    const supplied = { ...draft.value, base_url: draft.value.base_url.trim(), token: draft.value.token.trim() }
    if (!supplied.token) throw new Error('Введите Bearer-токен станции.')
    if (!supplied.base_url) throw new Error('Укажите адрес станции.')
    const identity = await discover_station(supplied)
    const connection = { ...supplied, api_base_url: identity.api_base_url }
    const [next_status, next_system] = await Promise.all([
      read_station_status(connection), read_station_system(connection),
    ])
    activate_station_session(connection, identity.station_name ?? selected_station.value?.station_name ?? identity.station_id ?? selected_station.value?.station_id ?? selected_station.value?.service_name ?? '')
    status.value = next_status
    system.value = next_system
    draft.value = connection
    notice.value = 'Соединение установлено.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось подключиться к станции.'
    const address = draft.value.base_url
    deactivate_station_session()
    try { save_station_connection({ base_url: address, token: '' }) } catch { /* saved address is optional */ }
    draft.value = { base_url: address, token: '' }
  } finally { loading.value = false }
}

async function refresh(): Promise<void> {
  if (!station_connected.value) return
  loading.value = true
  error.value = ''
  try {
    const [next_status, next_system] = await Promise.all([
      read_station_status(station_connection.value), read_station_system(station_connection.value),
    ])
    status.value = next_status
    system.value = next_system
  } catch (cause) {
    // Keep the authenticated session alive across transient network errors.
    // The user explicitly ends it with «Отключиться» or by closing the app.
    error.value = cause instanceof Error ? cause.message : 'Станция временно недоступна. Повторите попытку.'
  } finally { loading.value = false }
}

function disconnect(): void {
  deactivate_station_session()
  status.value = null
  system.value = null
  draft.value = { base_url: '', token: '' }
  notice.value = 'Соединение завершено.'
}

onMounted(async () => {
  try {
    await restore_station_session()
    if (station_connected.value) {
      // Route views are recreated during navigation. Re-fetch the summary so
      // the system information is visible whenever the user returns to Узел.
      await refresh()
      return
    }
    if (station_connection.value.base_url) {
      draft.value = { ...station_connection.value, token: '' }
    }
    if (discovery_supported) await scan()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось восстановить сеанс.'
  }
})
</script>

<template>
  <section>
    <PageHeader title="Узел">
      <template #actions>
        <button v-if="station_connected" class="btn" :disabled="loading" @click="refresh">Обновить</button>
        <button v-if="station_connected" class="btn" :disabled="loading" @click="disconnect">Отключиться</button>
      </template>
    </PageHeader>

    <form v-if="!station_connected" class="panel form station-connect" @submit.prevent="connect">
      <h2>Выберите станцию</h2>
      <p class="muted">Подключитесь к Wi-Fi сети станции GEOSYNC. Приложение автоматически обнаружит доступные станции.</p>
      <div v-if="discovery_supported" class="discovery-block">
        <div class="button-row">
          <button class="btn btn-primary" type="button" :disabled="scanning" @click="scan">{{ scanning ? 'Поиск станций…' : 'Найти станции' }}</button>
          <span class="muted">{{ stations.length ? `Найдено: ${stations.length}` : 'Ожидание обнаружения' }}</span>
        </div>
        <div v-if="stations.length" class="station-list">
          <button v-for="station in stations" :key="station.service_name" type="button" class="station-choice" :class="{ selected: selected_station?.service_name === station.service_name }" @click="select_station(station)">
            <span class="station-choice-main"><strong>{{ station.station_name || station.service_name.replace(/\.local\.?$/, '') }}</strong><small>ID: {{ station.station_id || 'будет определён при подключении' }}</small></span>
            <span class="station-choice-address">{{ station.host }}:{{ station.port }}</span>
            <span class="station-choice-state">Требуется Bearer-токен</span>
          </button>
        </div>
        <p v-else-if="!scanning" class="muted">Станции не найдены. Проверьте подключение к Wi-Fi и повторите поиск.</p>
      </div>
      <p v-else class="notice">Автоматическое mDNS-обнаружение доступно в Android APK. В браузере используйте резервное ручное подключение.</p>
      <div class="form-grid connection-fields">
        <label class="wide">
          <span class="field-label">Адрес станции</span>
          <input v-model="draft.base_url" @input="draft.token = ''" required placeholder="http://192.168.77.1:8766" autocomplete="url" />
          <span v-if="selected_station" class="muted">Выбрано через mDNS: {{ selected_station.service_name }}</span>
        </label>
        <label class="wide">
          <span class="field-label">Bearer-токен</span>
          <input v-model="draft.token" required type="password" autocomplete="off" />
        </label>
      </div>
      <div class="button-row">
        <button class="btn btn-primary" type="submit" :disabled="loading || !draft.base_url.trim() || !draft.token.trim()">{{ loading ? 'Проверка API…' : 'Проверить и подключиться' }}</button>
      </div>
    </form>
    <section v-else class="panel station-summary">
      <div class="station-summary-heading">
        <div>
          <h2>{{ station_name || 'GEOSYNC Autonomous Station' }}</h2>
          <p class="muted">{{ station_connection.base_url }}</p>
        </div>
        <span class="status-online">Подключено</span>
      </div>
      <div v-if="status" class="summary-grid">
        <div><span>Станция</span><strong>{{ String(status.station_id ?? '—') }}</strong></div>
        <div><span>Состояние</span><strong>{{ String(status.state ?? '—') }}</strong></div>
        <div><span>Версия API</span><strong>{{ String(status.api_version ?? 'v1') }}</strong></div>
      </div>
      <details v-if="system" class="system-details" open>
        <summary>Системная информация</summary>
        <SystemInfoPanel :value="system" />
      </details>
    </section>
    <p v-if="error || station_session_error" class="notice notice-error" role="alert">{{ error || station_session_error }}</p>
    <p v-else-if="notice" class="notice">{{ notice }}</p>
  </section>
</template>

<style scoped>
.station-connect, .station-summary, .readiness-panel { max-width: 920px; padding: 22px; }
.readiness-panel { margin-top:16px; }
.readiness-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:14px; }
.readiness-heading h2 { margin:0 0 6px; }
.readiness-heading p { margin:0; }
.readiness-list { display:grid; gap:9px; margin-top:16px; }
.readiness-item { display:flex; align-items:center; gap:12px; min-width:0; padding:12px; border:1px solid var(--border); border-radius:10px; background:var(--surface); }
.readiness-item > div { display:grid; gap:3px; min-width:0; flex:1; }
.readiness-item small { color:var(--text-secondary); line-height:1.45; }
.readiness-state { display:grid; place-items:center; width:27px; height:27px; flex:0 0 27px; border-radius:50%; font-weight:800; }
.readiness-state.is-done { color:#176b3a; background:#e2f5e9; }
.readiness-state.is-pending { color:#8a5a13; background:#fff1d7; }
.readiness-manual { cursor:pointer; }
.readiness-manual input { width:18px; height:18px; flex:0 0 18px; }
.readiness-final { flex-wrap:wrap; background:var(--surface-subtle); }
.readiness-final-done { border-color:var(--success,#16834a); }
@media(max-width:600px) { .readiness-heading { flex-direction:column; } .readiness-final .btn { width:100%; } }
.station-connect h2, .station-summary h2 { margin-bottom: 8px; }
.station-connect > .muted { max-width: 660px; margin: 0; line-height: 1.65; }
.discovery-block { display:grid; gap:12px; margin-top:18px; }
.station-list { display:grid; gap:8px; }
.station-choice { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:center; gap:12px; width:100%; padding:15px; text-align:left; color:var(--text-primary); background:var(--surface); border:1px solid var(--border); border-radius:11px; cursor:pointer; box-shadow:0 1px 3px rgb(15 23 42 / .035); }
.station-choice.selected { border-color:#42aeb0; background:#effafa; box-shadow:0 0 0 3px rgb(8 127 140 / .09); }
.station-choice-main { display:grid; gap:4px; min-width:0; }
.station-choice-main small, .station-choice-address { color:var(--text-secondary); font-size:12px; overflow-wrap:anywhere; }
.station-choice-state { color:var(--success-text); font-size:12px; font-weight:650; white-space:nowrap; }
.manual-toggle { margin-top:14px; }
.connection-fields { margin-top:14px; }
.selected-address { display:grid; gap:6px; padding:12px 14px; border:1px solid var(--border); border-radius:10px; background:#f8fbfd; overflow-wrap:anywhere; }
.station-summary-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.summary-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; margin-top:20px; }
.summary-grid div { display:grid; gap:5px; padding:14px; border:1px solid var(--border); border-radius:11px; background:linear-gradient(180deg,#fff,#fbfdff); }
.summary-grid span { color:var(--text-secondary); font-size:12px; }
.system-details { margin-top:22px; padding-top:15px; border-top:1px solid #e7edf3; }
.system-details summary { cursor:pointer; }
.system-table-wrap { max-height:480px; overflow:auto; margin-top:12px; border:1px solid #e1e9f0; border-radius:11px; background:#fff; }
.system-table { width:100%; border-collapse:separate; border-spacing:0; font-size:12px; }
.system-table th, .system-table td { padding:10px 13px; border-bottom:1px solid #edf1f5; text-align:left; vertical-align:top; overflow-wrap:anywhere; }
.system-table thead th { position:sticky; top:0; z-index:1; background:#dce9f2; color:#20394f; border-bottom:2px solid #b7cbdc; font-size:11px; font-weight:750; letter-spacing:.045em; text-transform:uppercase; }
.system-table tbody th { width:38%; min-width:110px; color:#64778c; font-weight:600; font-family:var(--font-numeric); }
.system-table tbody td { color:#25384d; font-family:var(--font-numeric); }
.system-table tbody tr:last-child th, .system-table tbody tr:last-child td { border-bottom:0; }
.system-table tbody tr:hover { background:#f8fbfd; }
@media(max-width:600px) { .station-connect, .station-summary, .readiness-panel { padding:16px; } .station-summary-heading { flex-direction:column; } .station-choice { grid-template-columns:minmax(0,1fr) auto; } .station-choice-state { grid-column:1 / -1; } .system-table tbody th { min-width:105px; } .system-table th, .system-table td { padding:9px 10px; } }
</style>
