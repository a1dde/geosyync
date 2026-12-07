<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  clear_station_connection,
  discover_local_stations,
  discover_station,
  load_station_connection,
  read_station_cycles,
  read_station_devices,
  read_station_discovered_devices,
  read_station_points,
  read_station_recent_data,
  read_station_setups,
  read_station_status,
  read_station_system,
  run_station_cycle,
  save_station_connection,
  StationApiError,
  type StationConnection,
  type StationCycle,
  type StationCycleRunResult,
  type StationDevice,
  type StationDeviceDiscovery,
  type StationDiscovery,
  type StationPoint,
  type StationSetup,
  type DiscoveredStation,
  type StationRecord,
} from '@/api/station_client'
import PageHeader from '@/components/page_header.vue'

const connection = ref<StationConnection>({ base_url: '', token: '' })
const discovery = ref<StationDiscovery | null>(null)
const status = ref<Record<string, unknown> | null>(null)
const system = ref<Record<string, unknown> | null>(null)
const cycles = ref<StationCycle[]>([])
const devices = ref<StationDevice[]>([])
const device_discovery = ref<StationDeviceDiscovery | null>(null)
const points = ref<StationPoint[]>([])
const setups = ref<StationSetup[]>([])
const recent_records = ref<StationRecord[]>([])
const connection_error = ref('')
const action_message = ref('')
const cycle_outcome = ref<StationCycleRunResult | null>(null)
const cycle_refresh_warning = ref('')
const nearby_stations = ref<DiscoveredStation[]>([])
const nearby_stations_error = ref('')
const is_loading = ref(false)
const is_discovering = ref(false)
const running_cycle_id = ref('')
const is_connected = ref(false)
const has_native_bridge = Boolean(window.GeosyncStationBridge)

const manager_rows = computed(() => {
  const managers = status.value?.managers
  if (typeof managers !== 'object' || managers === null) return []
  return Object.entries(managers).map(([name, value]) => ({
    name,
    started: typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>).started === true
      : false,
  }))
})

const pending_sync = computed(() => {
  const managers = status.value?.managers
  if (typeof managers !== 'object' || managers === null) return null
  const storage = (managers as Record<string, unknown>).storage
  if (typeof storage !== 'object' || storage === null) return null
  const pending = (storage as Record<string, unknown>).pending_sync
  return typeof pending === 'number' ? pending : null
})

const system_os = computed(() => {
  const os_info = system.value?.os
  return typeof os_info === 'object' && os_info !== null
    ? (os_info as Record<string, unknown>)
    : null
})

const system_runtime = computed(() => {
  const runtime = system.value?.runtime
  return typeof runtime === 'object' && runtime !== null
    ? (runtime as Record<string, unknown>)
    : null
})

const system_memory = computed(() => {
  const memory = system.value?.memory
  return typeof memory === 'object' && memory !== null
    ? (memory as Record<string, unknown>)
    : null
})

const system_filesystem = computed(() => {
  const filesystem = system.value?.filesystem
  return typeof filesystem === 'object' && filesystem !== null
    ? (filesystem as Record<string, unknown>)
    : null
})

const instrument_devices = computed(() =>
  devices.value.filter((device) =>
    ['tps', 'total_station', 'leica'].includes(device.kind.toLowerCase()),
  ),
)

const detected_devices = computed(() => device_discovery.value?.detected ?? [])

const sensor_devices = computed(() =>
  devices.value.filter((device) =>
    !['tps', 'total_station', 'leica'].includes(device.kind.toLowerCase()),
  ),
)

function format_bytes(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—'
  const units = ['Б', 'КиБ', 'МиБ', 'ГиБ', 'ТиБ']
  let size = value
  let unit_index = 0
  while (size >= 1024 && unit_index < units.length - 1) {
    size /= 1024
    unit_index += 1
  }
  return `${size.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ${units[unit_index]}`
}

function format_catalog_record(record: Record<string, unknown>): string {
  return JSON.stringify(record, null, 2)
}

function device_label(device_id: string | undefined): string {
  if (!device_id) return 'Не указано'
  const device = devices.value.find((candidate) => candidate.id === device_id)
  return device ? `${device.name} (${device.id})` : device_id
}

function point_label(point_id: string): string {
  const point = points.value.find((candidate) => candidate.id === point_id)
  return point && typeof point.name === 'string'
    ? `${point.name} (${point.id})`
    : point_id
}

function setup_label(setup_id: string | undefined): string {
  if (!setup_id) return 'Не указана'
  const setup = setups.value.find((candidate) => candidate.id === setup_id)
  return setup && typeof setup.name === 'string'
    ? `${setup.name} (${setup.id})`
    : setup_id
}

function detected_device_status(device: StationDeviceDiscovery['detected'][number]): string {
  if (device.already_registered) return 'Уже зарегистрирован'
  if (device.registered) return 'Зарегистрирован'
  return 'Обнаружен'
}

function format_scan_time(value: string | null | undefined): string {
  if (!value) return 'Сканирование ещё не выполнялось'
  const parsed_date = new Date(value)
  return Number.isNaN(parsed_date.getTime())
    ? value
    : parsed_date.toLocaleString('ru-RU')
}

function cycle_sensor_ids(cycle: StationCycle): string[] {
  return [...new Set([
    ...(cycle.sensor_ids ?? []),
    ...(cycle.sensor_id ? [cycle.sensor_id] : []),
  ])]
}

function format_uptime(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—'
  const total_minutes = Math.floor(value / 60)
  const days = Math.floor(total_minutes / (60 * 24))
  const hours = Math.floor((total_minutes % (60 * 24)) / 60)
  const minutes = total_minutes % 60
  return days ? `${days} д ${hours} ч` : `${hours} ч ${minutes} мин`
}

function record_date(record: StationRecord): string {
  const date = record.recorded_at ?? record.observed_at
  if (typeof date !== 'string') return 'Время неизвестно'
  const parsed_date = new Date(date)
  return Number.isNaN(parsed_date.getTime())
    ? date
    : parsed_date.toLocaleString('ru-RU')
}

function record_label(record: StationRecord): string {
  if (typeof record.point_name === 'string') return record.point_name
  if (typeof record.sensor_name === 'string') return record.sensor_name
  if (typeof record.cycle_id === 'string') return `Цикл ${record.cycle_id}`
  return typeof record.event_id === 'string' ? record.event_id : 'Запись станции'
}

function raw_payload(record: StationRecord): string {
  const payload = record.geocom_raw ?? record.raw_responses ?? record.measurements ?? record.values
  return JSON.stringify(payload ?? record, null, 2)
}

async function find_local_stations(): Promise<void> {
  is_discovering.value = true
  nearby_stations_error.value = ''
  nearby_stations.value = []
  try {
    nearby_stations.value = await discover_local_stations()
    if (!nearby_stations.value.length) {
      nearby_stations_error.value = 'Станции не найдены. Проверьте Wi-Fi сеть и адрес вручную.'
    }
  } catch (error) {
    nearby_stations_error.value = error instanceof Error
      ? error.message
      : 'Не удалось найти станции в локальной сети.'
  } finally {
    is_discovering.value = false
  }
}

function select_local_station(station: DiscoveredStation): void {
  connection.value.base_url = station.base_url
  connection.value.api_base_url = undefined
  nearby_stations.value = []
  nearby_stations_error.value = ''
}

async function refresh_station(): Promise<boolean> {
  connection_error.value = ''
  action_message.value = ''
  is_loading.value = true
  try {
    const station_discovery = await discover_station(connection.value)
    if (!connection.value.token.trim()) {
      throw new Error('Введите Bearer-токен станции.')
    }
    connection.value = {
      ...connection.value,
      api_base_url: station_discovery.api_base_url,
    }
    const [
      station_status,
      station_system,
      station_cycles,
      station_devices,
      station_device_discovery,
      station_points,
      station_setups,
      recent_data,
    ] = await Promise.all([
      read_station_status(connection.value),
      read_station_system(connection.value),
      read_station_cycles(connection.value),
      read_station_devices(connection.value),
      read_station_discovered_devices(connection.value),
      read_station_points(connection.value),
      read_station_setups(connection.value),
      read_station_recent_data(connection.value),
    ])
    discovery.value = station_discovery
    status.value = station_status
    system.value = station_system
    cycles.value = station_cycles
    devices.value = station_devices
    device_discovery.value = station_device_discovery
    points.value = station_points
    setups.value = station_setups
    recent_records.value = [...recent_data.records].reverse()
    is_connected.value = true
    try {
      save_station_connection(connection.value)
    } catch {
      action_message.value = 'Соединение установлено, но параметры не удалось сохранить для этой сессии.'
    }
    return true
  } catch (error) {
    is_connected.value = false
    discovery.value = null
    status.value = null
    system.value = null
    cycles.value = []
    devices.value = []
    device_discovery.value = null
    points.value = []
    setups.value = []
    recent_records.value = []
    connection_error.value = error instanceof StationApiError && error.status === 401
      ? 'Токен не принят станцией. Проверьте Bearer-токен.'
      : error instanceof Error ? error.message : 'Не удалось подключиться к станции.'
    return false
  } finally {
    is_loading.value = false
  }
}

function disconnect_station(): void {
  clear_station_connection()
  connection.value = { base_url: '', token: '' }
  discovery.value = null
  status.value = null
  system.value = null
  cycles.value = []
  devices.value = []
  device_discovery.value = null
  points.value = []
  setups.value = []
  recent_records.value = []
  cycle_outcome.value = null
  cycle_refresh_warning.value = ''
  is_connected.value = false
  connection_error.value = ''
  action_message.value = 'Сеанс станции завершён.'
}

async function start_cycle(cycle: StationCycle): Promise<void> {
  if (!cycle.enabled || running_cycle_id.value) return
  running_cycle_id.value = cycle.id
  connection_error.value = ''
  action_message.value = ''
  cycle_outcome.value = null
  cycle_refresh_warning.value = ''
  try {
    const response = await run_station_cycle(connection.value, cycle.id)
    cycle_outcome.value = response.result
    if (!await refresh_station()) {
      cycle_refresh_warning.value = 'Результат запуска получен, но обновить данные станции не удалось.'
    }
  } catch (error) {
    connection_error.value = error instanceof Error
      ? error.message
      : `Не удалось запустить цикл «${cycle.name}».`
  } finally {
    running_cycle_id.value = ''
  }
}

onMounted(() => {
  try {
    connection.value = load_station_connection()
  } catch (error) {
    connection_error.value = error instanceof Error
      ? error.message
      : 'Не удалось прочитать параметры станции.'
  }
})
</script>

<template>
  <section>
    <PageHeader title="Узел">
      <template #actions>
        <button
          v-if="is_connected"
          class="btn"
          :disabled="is_loading"
          @click="refresh_station()"
        >
          Обновить
        </button>
        <button v-if="is_connected" class="btn" @click="disconnect_station()">
          Отключиться
        </button>
      </template>
    </PageHeader>

    <form v-if="!is_connected" class="panel connection-panel" @submit.prevent="refresh_station()">
      <h2>Подключение к узлу</h2>
      <p class="muted">
        Найдите станцию по mDNS или укажите её адрес вручную, затем введите Bearer-токен.
      </p>
      <div class="station-discovery">
        <button
          v-if="has_native_bridge"
          class="btn"
          type="button"
          :disabled="is_discovering || is_loading"
          @click="find_local_stations()"
        >
          {{ is_discovering ? 'Поиск…' : 'Найти станции в сети' }}
        </button>
        <p v-else class="muted">
          Автопоиск по mDNS доступен в APK. Для веб-клиента укажите адрес вручную.
        </p>
        <ul v-if="nearby_stations.length" class="nearby-stations">
          <li v-for="station in nearby_stations" :key="station.service_name">
            <span>{{ station.service_name }} · {{ station.host }}:{{ station.port }}</span>
            <button class="btn" type="button" @click="select_local_station(station)">
              Выбрать
            </button>
          </li>
        </ul>
        <p v-if="nearby_stations_error" class="notice notice-warning" role="status">
          {{ nearby_stations_error }}
        </p>
      </div>
      <label>
        Адрес станции
        <input
          v-model="connection.base_url"
          @input="connection.api_base_url = undefined"
          type="url"
          inputmode="url"
          autocomplete="url"
          placeholder="http://192.168.77.1:8766"
          required
        />
      </label>
      <label>
        Bearer-токен
        <input
          v-model="connection.token"
          type="password"
          autocomplete="off"
          required
        />
      </label>
      <p class="notice notice-warning">
        В локальной сети HTTP не шифрует токен. Подключайтесь только к доверенной сети станции.
        Токен хранится только до закрытия приложения.
      </p>
      <button class="btn btn-primary" type="submit" :disabled="is_loading">
        {{ is_loading ? 'Подключение…' : 'Подключиться' }}
      </button>
    </form>

    <p v-if="connection_error" class="notice notice-error" role="alert">
      {{ connection_error }}
    </p>
    <p v-else-if="action_message" class="notice" role="status">
      {{ action_message }}
    </p>
    <p
      v-if="cycle_outcome"
      class="notice"
      :class="cycle_outcome.summary.ok ? 'notice-success' : 'notice-warning'"
      role="status"
    >
      Цикл {{ cycle_outcome.summary.ok ? 'выполнен' : 'завершился с ошибками' }}:
      статус {{ cycle_outcome.summary.status }},
      неуспешных измерений {{ cycle_outcome.summary.failed_measurements_count }}
      <span v-if="cycle_outcome.summary.measurement_records_count !== undefined">
        из {{ cycle_outcome.summary.measurement_records_count }}
      </span>.
    </p>
    <p v-if="cycle_refresh_warning" class="notice notice-warning" role="status">
      {{ cycle_refresh_warning }}
    </p>

    <template v-if="is_connected">
      <section class="panel station-summary">
        <div>
          <h2>{{ discovery?.station_name || 'Узел' }}</h2>
          <p class="muted">
            {{ discovery?.station_id || 'ID не передан' }} · {{ connection.base_url }}
          </p>
        </div>
        <span class="status-online">Подключено</span>
      </section>

      <section class="panel">
        <h2>Состояние служб</h2>
        <dl v-if="manager_rows.length" class="manager-list">
          <div v-for="manager in manager_rows" :key="manager.name">
            <dt>{{ manager.name }}</dt>
            <dd :class="manager.started ? 'state-ok' : 'state-error'">
              {{ manager.started ? 'Работает' : 'Остановлена' }}
            </dd>
          </div>
        </dl>
        <p v-else class="muted">Сведения о службах не получены.</p>
        <p v-if="pending_sync !== null" class="muted">
          Ожидают синхронизации: <strong>{{ pending_sync }}</strong>
        </p>
      </section>

      <section class="panel">
        <h2>Система и накопитель</h2>
        <dl class="system-list">
          <div><dt>ОС</dt><dd>{{ system_os?.name || '—' }}</dd></div>
          <div><dt>Архитектура</dt><dd>{{ system_os?.architecture || '—' }}</dd></div>
          <div><dt>Время работы</dt><dd>{{ format_uptime(system_runtime?.uptime_seconds) }}</dd></div>
          <div><dt>Память</dt><dd>{{ format_bytes(system_memory?.available_bytes) }} свободно</dd></div>
          <div><dt>DATA</dt><dd>{{ format_bytes(system_filesystem?.free_bytes) }} свободно</dd></div>
        </dl>
      </section>

      <section class="panel">
        <h2>Оборудование</h2>
        <p v-if="!instrument_devices.length" class="muted">Оборудование не настроено.</p>
        <ul v-else class="resource-list">
          <li v-for="device in instrument_devices" :key="device.id">
            <strong>{{ device.name }}</strong>
            <span>{{ device.kind }} · {{ device.enabled ? 'Включено' : 'Отключено' }}</span>
            <span>ID: {{ device.id }}<template v-if="device.driver"> · Драйвер: {{ device.driver }}</template></span>
          </li>
        </ul>
        <h3>Обнаруженные устройства</h3>
        <p v-if="device_discovery" class="muted">
          Поиск {{ device_discovery.started ? 'работает' : 'остановлен' }},
          интервал {{ device_discovery.interval_seconds }} сек.
          · Последняя проверка: {{ format_scan_time(device_discovery.last_scan) }}
        </p>
        <p v-if="device_discovery?.known_ports.length" class="muted">
          Настроенные последовательные порты: {{ device_discovery.known_ports.join(', ') }}
        </p>
        <p v-if="!detected_devices.length" class="muted">Приборы не обнаружены.</p>
        <ul v-else class="resource-list">
          <li v-for="device in detected_devices" :key="device.device_id">
            <strong>{{ device.device_id }}</strong>
            <span>{{ detected_device_status(device) }}</span>
            <span v-if="device.port">Порт: {{ device.port }}</span>
            <span v-if="device.baud">Скорость: {{ device.baud }} бод</span>
          </li>
        </ul>
      </section>

      <section class="panel">
        <h2>Датчики</h2>
        <p v-if="!sensor_devices.length" class="muted">Датчики не настроены.</p>
        <ul v-else class="resource-list">
          <li v-for="device in sensor_devices" :key="device.id">
            <strong>{{ device.name }}</strong>
            <span>{{ device.kind }} · {{ device.enabled ? 'Включён' : 'Отключён' }}</span>
            <span>ID: {{ device.id }}<template v-if="device.driver"> · Драйвер: {{ device.driver }}</template></span>
          </li>
        </ul>
      </section>

      <section class="panel">
        <h2>Пункты</h2>
        <p v-if="!points.length" class="muted">Пункты не настроены.</p>
        <ul v-else class="resource-list">
          <li v-for="point in points" :key="point.id">
            <strong>{{ typeof point.name === 'string' ? point.name : point.id }}</strong>
            <span>ID: {{ point.id }}</span>
            <details>
              <summary>Координаты и параметры</summary>
              <pre>{{ format_catalog_record(point) }}</pre>
            </details>
          </li>
        </ul>
      </section>

      <section class="panel">
        <h2>Установки</h2>
        <p v-if="!setups.length" class="muted">Установки не настроены.</p>
        <ul v-else class="resource-list">
          <li v-for="setup in setups" :key="setup.id">
            <strong>{{ typeof setup.name === 'string' ? setup.name : setup.id }}</strong>
            <span>ID: {{ setup.id }}</span>
            <details>
              <summary>Параметры установки</summary>
              <pre>{{ format_catalog_record(setup) }}</pre>
            </details>
          </li>
        </ul>
      </section>

      <section class="panel">
        <h2>Циклы</h2>
        <p v-if="!cycles.length" class="muted">Станция не вернула список циклов.</p>
        <ul v-else class="cycle-list">
          <li v-for="cycle in cycles" :key="cycle.id">
            <div class="cycle-copy">
              <strong>{{ cycle.name }}</strong>
              <span>{{ cycle.cycle_type === 'sensors' ? 'Сенсоры' : 'Leica / TPS' }}</span>
              <span>{{ cycle.enabled ? 'Включён' : 'Отключён' }}</span>
              <span v-if="cycle.interval_seconds !== undefined">
                Интервал: {{ cycle.interval_seconds }} сек.
              </span>
              <span v-if="cycle.device_id">Прибор: {{ device_label(cycle.device_id) }}</span>
              <span v-if="cycle.setup_id">Установка: {{ setup_label(cycle.setup_id) }}</span>
              <span v-if="cycle.face_mode">Режим круга: {{ cycle.face_mode }}</span>
              <span v-if="cycle.point_ids?.length">
                Пункты: {{ cycle.point_ids.map(point_label).join(', ') }}
              </span>
              <span v-if="cycle_sensor_ids(cycle).length">
                Датчики: {{ cycle_sensor_ids(cycle).map(device_label).join(', ') }}
              </span>
            </div>
            <button
              class="btn"
              :disabled="!cycle.enabled || !!running_cycle_id"
              @click="start_cycle(cycle)"
            >
              {{ running_cycle_id === cycle.id ? 'Выполняется…' : 'Запустить сейчас' }}
            </button>
          </li>
        </ul>
      </section>

      <section class="panel">
        <h2>Последние записи</h2>
        <p v-if="!recent_records.length" class="muted">Записей пока нет.</p>
        <details v-for="record in recent_records" :key="String(record.event_id || `${record.kind}-${record.recorded_at}`)" class="record-row">
          <summary>
            <strong>{{ record_label(record) }}</strong>
            <span>{{ record.kind || 'запись' }}</span>
            <time>{{ record_date(record) }}</time>
          </summary>
          <dl class="record-meta">
            <div><dt>Тип цикла</dt><dd>{{ record.cycle_type || '—' }}</dd></div>
            <div><dt>Результат</dt><dd>{{ record.ok === true ? 'Успешно' : record.ok === false ? 'Ошибка' : '—' }}</dd></div>
          </dl>
          <details class="raw-record">
            <summary>Исходные данные</summary>
            <pre>{{ raw_payload(record) }}</pre>
          </details>
        </details>
      </section>
    </template>
  </section>
</template>

<style scoped>
.connection-panel { display: grid; gap: 12px; max-width: 560px; }
.connection-panel h2, .panel h2 { font-size: 16px; }
.connection-panel label { display: grid; gap: 5px; font-weight: 600; }
.station-discovery { display: grid; gap: 8px; }
.station-discovery > .muted { margin: 0; }
.nearby-stations { display: grid; gap: 8px; padding: 0; list-style: none; }
.nearby-stations li { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.muted { color: var(--text-secondary); }
.notice-warning { margin: 0; background: var(--warning-bg); color: var(--warning-text); }
.notice-success { margin: 0; background: var(--success-bg); color: var(--success-text); }
.station-summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.station-summary h2 { overflow-wrap: anywhere; }
.station-summary p { margin: 4px 0 0; }
.status-online, .state-ok { color: var(--success-text); }
.state-error { color: var(--danger-text); }
.manager-list, .system-list, .record-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px 18px; }
dl { margin: 12px 0 0; }
dt { color: var(--text-secondary); font-size: 12px; }
dd { margin: 2px 0 0; overflow-wrap: anywhere; }
.cycle-list { display: grid; gap: 8px; padding: 0; list-style: none; }
.cycle-list li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid var(--border); }
.cycle-copy { display: grid; gap: 2px; min-width: 0; }
.cycle-copy span { color: var(--text-secondary); font-size: 12px; }
.resource-list { display: grid; gap: 10px; padding: 0; list-style: none; }
.resource-list > li { display: grid; gap: 4px; padding: 10px 0; border-top: 1px solid var(--border); }
.resource-list > li > span { color: var(--text-secondary); font-size: 12px; }
.panel h3 { margin: 18px 0 8px; font-size: 14px; }
.record-row { padding: 8px 0; border-top: 1px solid var(--border); }
.record-row summary strong { min-width: 0; overflow-wrap: anywhere; }
.record-row summary span, .record-row summary time { flex: none; color: var(--text-secondary); font-size: 12px; }
.record-meta { margin-bottom: 10px; }
.raw-record summary { justify-content: flex-start; color: var(--text-secondary); }
.raw-record summary::after { margin-left: 0; }
pre { max-height: 360px; overflow: auto; padding: 10px; background: var(--surface-alt); white-space: pre-wrap; overflow-wrap: anywhere; font: 12px var(--font-numeric); }
@media (max-width: 600px) {
  .station-summary, .cycle-list li, .nearby-stations li { align-items: flex-start; flex-direction: column; }
  .cycle-list .btn { width: 100%; }
}
</style>
