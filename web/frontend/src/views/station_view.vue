<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import {
  clear_station_connection,
  delete_station_measurements,
  download_station_export,
  discover_local_stations,
  discover_station,
  load_station_connection,
  learn_station_point,
  measure_station_point,
  read_station_logs,
  read_station_config_section,
  run_station_command,
  patch_station_config,
  patch_station_cycle,
  read_station_cycles,
  read_station_devices,
  read_station_device_drivers,
  aim_station_telescope,
  activate_station_telescope,
  park_station_telescope,
  read_station_telescope_face,
  set_station_telescope_face,
  is_kolida_device,
  choose_default_tps_device,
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
  type StationConfigSection,
  type StationCommandAction,
  type StationCycle,
  type StationCycleRunResult,
  type StationDevice,
  type StationDeviceDriver,
  type StationDeviceDiscovery,
  type StationDiscovery,
  type StationPoint,
  type StationSetup,
  type DiscoveredStation,
  type StationRecord,
} from '@/api/station_client'
import PageHeader from '@/components/page_header.vue'
import JsonTreeViewer from '@/components/json_tree_viewer.vue'
import StationResultPanel from '@/components/station_result_panel.vue'
import {
  normalize_system_info, format_system_bytes as format_bytes,
  format_system_uptime as format_uptime, format_system_percent as format_percent,
  format_system_load as format_load_average, format_system_timestamp,
  format_system_info_summary,
} from '@/domain/system_info'

const connection = ref<StationConnection>({ base_url: '', token: '' })
const discovery = ref<StationDiscovery | null>(null)
const status = ref<Record<string, unknown> | null>(null)
const system = ref<Record<string, unknown> | null>(null)
const cycles = ref<StationCycle[]>([])
const devices = ref<StationDevice[]>([])
const device_drivers = ref<StationDeviceDriver[]>([])
const tps_control_step = ref('1')
const tps_control_message = ref('')
const tps_control_error = ref('')
const tps_control_running = ref(false)
const tps_control_last_angles = ref<number[] | null>(null)
const tps_current_face = ref<'face_i' | 'face_ii' | null>(null)
const tps_face_busy = ref(false)
const tps_remote_open = ref(false)
const device_discovery = ref<StationDeviceDiscovery | null>(null)
const points = ref<StationPoint[]>([])
const setups = ref<StationSetup[]>([])
const recent_records = ref<StationRecord[]>([])
const connection_error = ref('')
const action_message = ref('')
const cycle_outcome = ref<StationCycleRunResult | null>(null)
const cycle_refresh_warning = ref('')
const operation_result = ref<unknown | null>(null)
const operation_result_title = ref('Результат API')
const operation_result_is_console = ref(false)
const selected_device_id = ref('')
const selected_point_id = ref('')
const selected_setup_id = ref('')
const manual_face_mode = ref('per_point_two_face')
const manual_use_atr = ref(true)
const manual_busy = ref(false)
const manual_learn_failed_face = ref<'face_i' | 'face_ii' | null>(null)
const schedule_drafts = ref<Record<string, {
  enabled: boolean
  start_time: string
  end_time: string
  start_date: string
  end_date: string
}>>({})
const nearby_stations = ref<DiscoveredStation[]>([])
const nearby_stations_error = ref('')
const is_loading = ref(false)
const is_discovering = ref(false)
const running_cycle_id = ref('')
const is_connected = ref(false)
const has_native_bridge = Boolean(window.GeosyncStationBridge)
const command_busy = ref(false)
const config_busy = ref(false)
const config_section = ref<StationConfigSection>('cycles')
const config_section_data = ref<unknown | null>(null)
const config_item_id = ref('')
const config_field = ref('')
const config_patch_value = ref('{}')
const config_message = ref('')
const recent_limit = ref('50')
const log_lines = ref('200')
const recent_kind = ref('')
const learn_point_name = ref('')
const learn_numeric_id = ref('')
const learn_create_if_missing = ref(false)

type ResectionRow = {
  id: string
  event_id: string
  northing: string
  easting: string
  height: string
  instrument_height_m: string
  reflector_height_m: string
}

type ResectionResult = {
  northing: number
  easting: number
  height: number
  zerodir_rad: number
  zerodir_deg: number
  rms_mm: number
  iterations: number
  point_count: number
}

const learn_records = ref<StationRecord[]>([])
const resection_rows = ref<ResectionRow[]>([new_resection_row(), new_resection_row(), new_resection_row()])
const resection_busy = ref(false)
const resection_result = ref<ResectionResult | null>(null)
const resection_message = ref('')
const active_station_tab = ref<'operation' | 'resection' | 'config'>('operation')

function new_resection_row(): ResectionRow {
  return { id: `resection-${Math.random().toString(36).slice(2)}`, event_id: '', northing: '', easting: '', height: '', instrument_height_m: '', reflector_height_m: '0' }
}

function finite_input(value: unknown, label: string): number {
  const normalized = typeof value === 'string' ? value.trim() : String(value ?? '').trim()
  const parsed = Number(normalized)
  if (!normalized || !Number.isFinite(parsed)) throw new Error(`Проверьте поле «${label}».`)
  return parsed
}

function wrap_angle(value: number): number {
  const full = 2 * Math.PI
  return ((value % full) + full) % full
}

function solve_linear_system(matrix: number[][], vector: number[]): number[] {
  const n = vector.length
  const a = matrix.map((row, index) => [...row, vector[index]])
  for (let column = 0; column < n; column += 1) {
    let pivot = column
    for (let row = column + 1; row < n; row += 1) {
      if (Math.abs(a[row][column]) > Math.abs(a[pivot][column])) pivot = row
    }
    if (Math.abs(a[pivot][column]) < 1e-10) throw new Error('Фиксированные точки расположены почти на одной линии или геометрия засечки недостаточна.')
    ;[a[column], a[pivot]] = [a[pivot], a[column]]
    const divisor = a[column][column]
    for (let j = column; j <= n; j += 1) a[column][j] /= divisor
    for (let row = 0; row < n; row += 1) {
      if (row === column) continue
      const factor = a[row][column]
      for (let j = column; j <= n; j += 1) a[row][j] -= factor * a[column][j]
    }
  }
  return a.map((row) => row[n])
}

function calculate_resection(): void {
  resection_message.value = ''
  resection_result.value = null
  try {
    const observations = resection_rows.value.map((row) => {
      const record = learn_records.value.find((item) => String(item.event_id ?? '') === row.event_id)
      if (!record) throw new Error('Для каждой строки выберите сохранённую запись Learn.')
      if (record.ok !== true) throw new Error(`Learn для ${record.point_name ?? record.point_id ?? 'точки'} завершился с ошибкой.`)
      const hz = Number(record.hz_rad)
      const v = Number(record.v_rad)
      const distance = Number(record.slope_distance_m)
      if (![hz, v, distance].every(Number.isFinite) || distance <= 0 || v <= 0 || v >= Math.PI) {
        throw new Error(`В записи Learn ${record.point_name ?? record.point_id ?? ''} нет корректного угла или наклонного расстояния.`)
      }
      return {
        point_id: String(record.point_id ?? ''),
        northing: finite_input(row.northing, 'N фиксированной точки'),
        easting: finite_input(row.easting, 'E фиксированной точки'),
        height: finite_input(row.height, 'H фиксированной точки'),
        instrument_height_m: finite_input(row.instrument_height_m, 'Высота прибора'),
        reflector_height_m: finite_input(row.reflector_height_m || '0', 'Высота отражателя'),
        hz, v, distance,
        horizontal: distance * Math.sin(v),
        vertical: distance * Math.cos(v),
      }
    })
    if (observations.length < 3) throw new Error('Для расчёта выберите не менее трёх фиксированных точек.')
    if (new Set(observations.map((item) => item.point_id)).size !== observations.length) throw new Error('Одна и та же точка Learn выбрана несколько раз. Выберите разные фиксированные точки.')

    // Initial plan position from the linearized trilateration equations.
    const first = observations[0]
    const normal = [[0, 0], [0, 0]]
    const rhs = [0, 0]
    for (const item of observations.slice(1)) {
      const a = 2 * (item.northing - first.northing)
      const b = 2 * (item.easting - first.easting)
      const c = item.northing ** 2 + item.easting ** 2 - first.northing ** 2 - first.easting ** 2
        - (item.horizontal ** 2 - first.horizontal ** 2)
      normal[0][0] += a * a; normal[0][1] += a * b
      normal[1][0] += a * b; normal[1][1] += b * b
      rhs[0] += a * c; rhs[1] += b * c
    }
    const [initial_n, initial_e] = solve_linear_system(normal, rhs)
    const orientation_sin = observations.reduce((sum, item) => sum + Math.sin(item.hz - Math.atan2(item.easting - initial_e, item.northing - initial_n)), 0)
    const orientation_cos = observations.reduce((sum, item) => sum + Math.cos(item.hz - Math.atan2(item.easting - initial_e, item.northing - initial_n)), 0)
    const initial_orientation = Math.atan2(orientation_sin, orientation_cos)
    const initial_h = observations.reduce((sum, item) => sum + item.height + item.reflector_height_m
      - item.instrument_height_m - item.vertical, 0) / observations.length
    let parameters = [initial_n, initial_e, initial_h, initial_orientation]

    const residuals = (values: number[]): number[] => observations.flatMap((item) => {
      const angle = item.hz - values[3]
      return [
        item.northing - values[0] - item.horizontal * Math.cos(angle),
        item.easting - values[1] - item.horizontal * Math.sin(angle),
        item.height + item.reflector_height_m - values[2] - item.instrument_height_m - item.vertical,
      ]
    })
    let iterations = 0
    for (; iterations < 30; iterations += 1) {
      const base = residuals(parameters)
      const jacobian = parameters.map((value, column) => {
        const step = column === 3 ? 1e-7 : 1e-4
        const shifted = [...parameters]
        shifted[column] = value + step
        const changed = residuals(shifted)
        return changed.map((entry, index) => (entry - base[index]) / step)
      })
      const normal_matrix = Array.from({ length: 4 }, () => [0, 0, 0, 0])
      const normal_vector = [0, 0, 0, 0]
      for (let row = 0; row < base.length; row += 1) {
        for (let i = 0; i < 4; i += 1) {
          normal_vector[i] -= jacobian[i][row] * base[row]
          for (let j = 0; j < 4; j += 1) normal_matrix[i][j] += jacobian[i][row] * jacobian[j][row]
        }
      }
      const delta = solve_linear_system(normal_matrix, normal_vector)
      parameters = parameters.map((value, index) => value + delta[index])
      if (Math.hypot(...delta.slice(0, 3), delta[3] * 10) < 1e-8) { iterations += 1; break }
    }
    const final_residuals = residuals(parameters)
    const rms = Math.sqrt(final_residuals.reduce((sum, value) => sum + value * value, 0) / final_residuals.length)
    if (!parameters.every(Number.isFinite) || !Number.isFinite(rms) || rms > 0.05) {
      throw new Error(`Расчёт не сошёлся или невязки превышают 50 мм (${(rms * 1000).toFixed(1)} мм). Проверьте координаты, высоты, Learn и геометрию точек.`)
    }
    resection_result.value = {
      northing: parameters[0], easting: parameters[1], height: parameters[2],
      zerodir_rad: wrap_angle(parameters[3]), zerodir_deg: wrap_angle(parameters[3]) * 180 / Math.PI,
      rms_mm: rms * 1000, iterations, point_count: observations.length,
    }
  } catch (error) {
    resection_message.value = error instanceof Error ? error.message : 'Не удалось выполнить расчёт стояния.'
  }
}

async function load_learn_records(): Promise<void> {
  if (command_busy.value || config_busy.value || manual_busy.value || resection_busy.value || running_cycle_id.value) return
  resection_busy.value = true
  resection_message.value = ''
  try {
    const data = await read_station_recent_data(connection.value, 1000, 'learn')
    learn_records.value = data.records.filter((record) => record.kind === 'learn' && record.ok === true)
    if (!learn_records.value.length) resection_message.value = 'Успешных записей Learn пока нет. Сначала выполните Learn для фиксированных точек.'
  } catch (error) {
    resection_message.value = error instanceof Error ? error.message : 'Не удалось загрузить записи Learn.'
  } finally { resection_busy.value = false }
}

function resection_record_changed(row: ResectionRow): void {
  const record = learn_records.value.find((item) => String(item.event_id ?? '') === row.event_id)
  if (!record) return
  const point = typeof record.point_snapshot === 'object' && record.point_snapshot !== null
    ? record.point_snapshot as Record<string, unknown> : {}
  const setup = typeof record.setup_snapshot === 'object' && record.setup_snapshot !== null
    ? record.setup_snapshot as Record<string, unknown> : {}
  if (row.northing === '' && Number.isFinite(Number(point.northing))) row.northing = String(point.northing)
  if (row.easting === '' && Number.isFinite(Number(point.easting))) row.easting = String(point.easting)
  if (row.height === '' && Number.isFinite(Number(point.height))) row.height = String(point.height)
  row.instrument_height_m = String(Number(setup.instrument_height_m ?? 0))
  row.reflector_height_m = String(Number(point.reflector_height_m ?? 0))
  resection_result.value = null
}

async function apply_resection_to_setup(): Promise<void> {
  const result = resection_result.value
  if (!result || !selected_setup_id.value || config_busy.value || command_busy.value || manual_busy.value) return
  if (!window.confirm(`Записать рассчитанное стояние в Setup ${selected_setup_id.value}?\nN=${result.northing.toFixed(4)}\nE=${result.easting.toFixed(4)}\nH=${result.height.toFixed(4)}\nzerodir=${result.zerodir_rad.toFixed(8)} rad`)) return
  config_busy.value = true
  resection_message.value = ''
  try {
    const patch = { northing: result.northing, easting: result.easting, height: result.height, zerodir_rad: result.zerodir_rad }
    const response = await patch_station_config(connection.value, 'setups', patch, selected_setup_id.value)
    resection_message.value = 'Координаты и ориентировка сохранены в Setup через PATCH.'
    await refresh_station()
    set_operation_result(`Расчёт стояния → PATCH ${selected_setup_id.value}`, unwrap_result(response))
  } catch (error) {
    resection_message.value = error instanceof Error ? error.message : 'Не удалось записать координаты в Setup.'
  } finally { config_busy.value = false }
}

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

const next_cycle_runs = computed<Record<string, string>>(() => {
  const managers = status.value?.managers
  if (typeof managers !== 'object' || managers === null) return {}
  const cycle_manager = (managers as Record<string, unknown>).cycles
  if (typeof cycle_manager !== 'object' || cycle_manager === null) return {}
  const next_runs = (cycle_manager as Record<string, unknown>).next_runs
  return typeof next_runs === 'object' && next_runs !== null
    ? next_runs as Record<string, string>
    : {}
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
    ['tps', 'total_station', 'leica', 'kolida'].includes(device.kind.toLowerCase()),
  ),
)
const selected_instrument_device = computed(() =>
  instrument_devices.value.find((device) => device.id === selected_device_id.value) ?? null,
)
const selected_instrument_driver = computed(() =>
  device_drivers.value.find((driver) => driver.key === selected_instrument_device.value?.driver) ?? null,
)
const selected_tps_capabilities = computed(() => {
  const device = selected_instrument_device.value
  const driver = selected_instrument_driver.value
  const capabilities = driver?.capabilities
  // KTS-591 advertises direct relative positioning and zero-angle parking in Field_Node.
  // Keep the UI usable with older Field_Node builds that omit capability metadata.
  const kolida = device ? is_kolida_device(device) : false
  // Older Field_Node versions may return an empty capabilities object while
  // still providing the top-level flags. Treat each source independently.
  return {
    activation: capabilities?.supports_activation === true || driver?.supports_activation === true,
    aiming: capabilities?.supports_aiming === true || driver?.supports_aiming === true || kolida,
    parking: capabilities?.supports_parking === true || driver?.supports_parking === true || kolida,
    autoActivation: capabilities?.supports_auto_activation === true || driver?.supports_auto_activation === true,
  }
})
const tps_selection_required = computed(() => !selected_instrument_device.value
  && instrument_devices.value.filter((device) => device.enabled).length > 1)
const tps_step_is_valid = computed(() => {
  const step = Number(tps_control_step.value)
  return Number.isFinite(step) && step >= 0.001 && step <= 5
})

watch(selected_device_id, () => {
  tps_control_last_angles.value = null
  tps_current_face.value = null
  tps_control_message.value = ''
  tps_control_error.value = ''
})

const detected_devices = computed(() => device_discovery.value?.detected ?? [])

const sensor_devices = computed(() =>
  devices.value.filter((device) =>
    !['tps', 'total_station', 'leica', 'kolida'].includes(device.kind.toLowerCase()),
  ),
)

const config_entries = computed<Array<{ id: string; value: Record<string, unknown> }>>(() => {
  const raw = config_section_data.value
  if (Array.isArray(raw)) return raw.filter((item) => typeof item === 'object' && item !== null)
    .map((item) => ({ id: String((item as Record<string, unknown>).id ?? ''), value: item as Record<string, unknown> }))
  if (typeof raw !== 'object' || raw === null) return []
  const record = raw as Record<string, unknown>
  if (config_section.value === 'setups') {
    return Object.entries(record).filter(([, value]) => typeof value === 'object' && value !== null)
      .map(([id, value]) => ({ id, value: value as Record<string, unknown> }))
  }
  return [{ id: '', value: record }]
})

const selected_config_entry = computed(() => config_entries.value.find((entry) => entry.id === config_item_id.value)
  ?? config_entries.value[0] ?? null)

const config_field_options = computed(() => {
  const documented: Record<StationConfigSection, string[]> = {
    cycles: ['name', 'enabled', 'interval_seconds', 'schedule', 'schedule.enabled', 'schedule.start_time', 'schedule.end_time', 'schedule.start_date', 'schedule.end_date', 'device_id', 'point_ids', 'face_mode', 'setup_id', 'cycle_type', 'sensor_ids'],
    devices: ['kind', 'name', 'enabled', 'driver', 'connection', 'options'],
    points: ['numeric_id', 'name', 'northing', 'easting', 'height', 'reflector_height_m', 'lens_shift_mm', 'learn_only'],
    setups: ['name', 'northing', 'easting', 'height', 'zerodir_rad', 'instrument_height_m', 'point_ids', 'save_raw_data', 'park_after_cycle'],
    station: ['station_id', 'station_name', 'data_dir', 'data_format', 'log_level', 'api_host', 'api_port', 'http_api_host', 'http_api_port', 'api_token'],
    connection: ['server_host', 'server_port', 'server_token', 'server_reconnect_seconds', 'heartbeat_interval'],
    wifi: ['enabled', 'ssid', 'password', 'interface', 'ip_address', 'gateway', 'netmask'],
  }
  const connection_fields = ['server_host', 'server_port', 'server_token', 'server_reconnect_seconds', 'heartbeat_interval']
  const existing = selected_config_entry.value ? Object.keys(selected_config_entry.value.value).filter((key) => key !== 'id'
    && !(config_section.value === 'station' && connection_fields.includes(key))) : []
  return [...new Set([...existing, ...documented[config_section.value]])]
})

const config_field_help = computed(() => {
  const help: Record<string, string> = {
    enabled: 'Включает или отключает элемент / цикл.', name: 'Человекочитаемое название объекта.',
    interval_seconds: 'Интервал автоматического запуска цикла, секунды.',
    schedule: 'Полный объект расписания JSON. Временные границы и календарные границы задаются парами.',
    'schedule.enabled': 'Включает или отключает независимые ограничения времени и дней месяца.',
    'schedule.start_time': 'Локальное время начала ежедневного окна, HH:MM; указывается вместе с end_time.',
    'schedule.end_time': 'Окончание окна, HH:MM, граница не включается. Время через полночь поддерживается.',
    'schedule.start_date': 'Начальный день месяца, DD.MM.YYYY; используется номер дня месяца.',
    'schedule.end_date': 'Конечный день месяца, DD.MM.YYYY; используется номер дня месяца.',
    face_mode: 'Режим круга: face_i, face_ii или per_point_two_face.',
    device_id: 'ID тахеометра, назначенного циклу.', point_ids: 'JSON-массив Point ID, измеряемых циклом.',
    setup_id: 'ID установки (Setup), используемой для измерений.', cycle_type: 'Тип цикла: leica или sensors.',
    sensor_ids: 'JSON-массив ID датчиков.', northing: 'Северная координата, метры.', easting: 'Восточная координата, метры.',
    height: 'Высота, метры.', reflector_height_m: 'Высота отражателя, метры.', lens_shift_mm: 'Поправка смещения линзы, миллиметры.',
    numeric_id: 'Числовой ID точки в тахеометре.', zerodir_rad: 'Ориентировка нулевого направления, радианы.',
    instrument_height_m: 'Высота прибора, метры.', park_after_cycle: 'Парковать тахеометр после измерительных операций; ручной Learn не паркует прибор.',
    save_raw_data: 'Сохранять исходные RAW GeoCOM-обмены в Measurements и Learn.',
    connection: 'Параметры подключения устройства в формате JSON-объекта.', options: 'Дополнительные опции устройства в формате JSON-объекта.',
    serial_port: 'Последовательный порт, например /dev/ttyUSB0.', baud: 'Скорость последовательного порта.',
    host: 'Адрес TCP-хоста.', port: 'TCP-порт.', initialize: 'Выполнять инициализацию прибора при подключении.',
    station_name: 'Название станции.', log_level: 'Уровень журналирования: DEBUG, INFO, WARNING, ERROR.',
    server_host: 'Адрес сервера синхронизации.', server_port: 'Порт сервера синхронизации.',
    server_reconnect_seconds: 'Пауза между переподключениями к серверу, секунды.', heartbeat_interval: 'Интервал heartbeat, секунды.',
    data_dir: 'Каталог хранения данных станции.', data_format: 'Формат хранения: json или csv.',
    api_host: 'Адрес привязки legacy API.', api_port: 'Порт legacy API.', http_api_host: 'Адрес привязки HTTP API.',
    http_api_port: 'Порт HTTP API.', api_token: 'Токен доступа к локальному API.', server_token: 'Токен синхронизации с сервером.',
    interface: 'Сетевой интерфейс Wi-Fi.', ip_address: 'Локальный IP-адрес Wi-Fi-интерфейса станции.', type: 'Тип подключения: serial или tcp.',
  }
  return help[config_field.value] ?? 'Введите новое значение в формате JSON. Для строк используйте кавычки, для чисел — без кавычек.'
})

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

function ensure_cycle_schedule_drafts(items: StationCycle[], force = false): void {
  const drafts = { ...schedule_drafts.value }
  for (const cycle of items) {
    if (drafts[cycle.id] && !force) continue
    drafts[cycle.id] = {
      enabled: cycle.schedule?.enabled ?? false,
      start_time: cycle.schedule?.start_time ?? '',
      end_time: cycle.schedule?.end_time ?? '',
      start_date: cycle.schedule?.start_date ?? '',
      end_date: cycle.schedule?.end_date ?? '',
    }
  }
  schedule_drafts.value = drafts
}

function format_cycle_schedule(cycle: StationCycle): string {
  const schedule = cycle.schedule
  if (!schedule?.enabled) return 'Расписание выключено'
  const parts: string[] = []
  if (schedule.start_date && schedule.end_date) {
    const first_day = schedule.start_date.slice(0, 2)
    const last_day = schedule.end_date.slice(0, 2)
    parts.push(Number(first_day) <= Number(last_day)
      ? `ежемесячно с ${first_day}-го по ${last_day}-е число`
      : `ежемесячно с ${first_day}-го числа до ${last_day}-го числа следующего месяца`)
  }
  if (schedule.start_time && schedule.end_time) {
    if (schedule.start_time === schedule.end_time) {
      parts.push('ежедневно круглосуточно')
    } else {
      parts.push(`ежедневно ${schedule.start_time}–${schedule.end_time}`)
      if (schedule.start_time > schedule.end_time) parts[parts.length - 1] += ' (через полночь)'
    }
  }
  return parts.length ? parts.join(' · ') : 'Дополнительных ограничений нет'
}

function format_next_run(cycle_id: string): string {
  const value = next_cycle_runs.value[cycle_id]
  if (!value) return 'Не рассчитано'
  const parsed_date = new Date(value)
  return Number.isNaN(parsed_date.getTime()) ? value : parsed_date.toLocaleString('ru-RU')
}

function unwrap_result(response: unknown): unknown {
  if (typeof response === 'object' && response !== null && 'result' in response) {
    return (response as Record<string, unknown>).result
  }
  return response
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
  connection.value.token = ''
  connection.value.api_base_url = undefined
  nearby_stations.value = []
  nearby_stations_error.value = ''
}

async function refresh_station(refresh_schedule_drafts = false): Promise<boolean> {
  connection_error.value = ''
  action_message.value = ''
  is_loading.value = true
  try {
    if (!connection.value.token.trim()) {
      throw new Error('Введите Bearer-токен станции.')
    }
    const station_discovery = await discover_station(connection.value)
    connection.value = {
      ...connection.value,
      api_base_url: station_discovery.api_base_url,
    }
    const [
      station_status,
      station_system,
      station_cycles,
      station_devices,
      station_drivers,
      station_device_discovery,
      station_points,
      station_setups,
      recent_data,
    ] = await Promise.all([
      read_station_status(connection.value),
      read_station_system(connection.value),
      read_station_cycles(connection.value),
      read_station_devices(connection.value),
      read_station_device_drivers(connection.value),
      read_station_discovered_devices(connection.value),
      read_station_points(connection.value),
      read_station_setups(connection.value),
      read_station_recent_data(connection.value),
    ])
    discovery.value = station_discovery
    status.value = station_status
    system.value = normalize_system_info(station_system)
    cycles.value = station_cycles
    ensure_cycle_schedule_drafts(station_cycles, refresh_schedule_drafts)
    devices.value = station_devices
    device_drivers.value = station_drivers
    device_discovery.value = station_device_discovery
    points.value = station_points
    setups.value = station_setups
    selected_device_id.value = choose_default_tps_device(station_devices, selected_device_id.value)
    if (!selected_point_id.value || !station_points.some((point) => point.id === selected_point_id.value)) {
      selected_point_id.value = station_points[0]?.id ?? ''
    }
    if (!selected_setup_id.value || !station_setups.some((setup) => setup.id === selected_setup_id.value)) {
      selected_setup_id.value = station_setups[0]?.id ?? ''
    }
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
    connection.value = { ...connection.value, token: '' }
    try { save_station_connection(connection.value) } catch { /* address persistence is optional */ }
    discovery.value = null
    status.value = null
    system.value = null
    cycles.value = []
    devices.value = []
    device_drivers.value = []
    tps_control_last_angles.value = null
    tps_control_message.value = ''
    tps_control_error.value = ''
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
  connection.value = { ...connection.value, token: '' }
  try { save_station_connection(connection.value) } catch { clear_station_connection() }
  discovery.value = null
  status.value = null
  system.value = null
  cycles.value = []
  devices.value = []
  device_drivers.value = []
  tps_control_last_angles.value = null
  tps_control_message.value = ''
  tps_control_error.value = ''
  device_discovery.value = null
  points.value = []
  setups.value = []
  recent_records.value = []
  schedule_drafts.value = {}
  cycle_outcome.value = null
  cycle_refresh_warning.value = ''
  operation_result.value = null
  operation_result_title.value = 'Результат API'
  operation_result_is_console.value = false
  is_connected.value = false
  connection_error.value = ''
  action_message.value = 'Сеанс станции завершён.'
}

async function set_tps_auto_activation(enabled: boolean): Promise<void> {
  const device = selected_instrument_device.value
  if (!device || !selected_tps_capabilities.value.autoActivation || command_busy.value || !is_connected.value) return
  command_busy.value = true
  tps_control_error.value = ''
  tps_control_message.value = ''
  try {
    await patch_station_config(connection.value, 'devices', { options: { auto_activate: enabled } }, device.id)
    devices.value = devices.value.map((item) => item.id === device.id
      ? { ...item, options: { ...(item.options ?? {}), auto_activate: enabled } } : item)
    tps_control_message.value = enabled
      ? 'Автоматическая активация GeoCOM включена.'
      : 'Автоматическая активация GeoCOM отключена.'
  } catch (error) {
    tps_control_error.value = error instanceof Error ? error.message : 'Не удалось изменить настройку автоматической активации.'
  } finally {
    command_busy.value = false
  }
}

async function refresh_tps_face(): Promise<void> {
  const device = selected_instrument_device.value
  if (!device || !device.enabled || !is_connected.value) return
  tps_face_busy.value = true
  try {
    const response = await read_station_telescope_face(connection.value, device.id)
    tps_current_face.value = response?.ok && response.result?.face ? response.result.face : null
  } catch (error) {
    tps_current_face.value = null
    tps_control_error.value = error instanceof Error ? error.message : 'Не удалось прочитать текущий Face.'
  } finally {
    tps_face_busy.value = false
  }
}


function open_tps_remote(): void {
  tps_remote_open.value = true
  tps_current_face.value = null
  tps_control_error.value = ''
}

async function change_tps_face(face: 'face_i' | 'face_ii'): Promise<void> {
  const device = selected_instrument_device.value
  if (!device || !device.enabled || !is_connected.value || command_busy.value || manual_busy.value) return
  if (!window.confirm(`Переключить тахеометр на Face ${face === 'face_i' ? 'I' : 'II'}?`)) return
  command_busy.value = true
  tps_control_error.value = ''
  tps_control_message.value = ''
  try {
    const response = await set_station_telescope_face(connection.value, device.id, face)
    if (!response?.ok || response.result?.face !== face) {
      throw new Error('Field_Node не подтвердил переключение Face.')
    }
    tps_current_face.value = response.result.face
    tps_control_message.value = `Тахеометр переключён на Face ${face === 'face_i' ? 'I' : 'II'}.`
  } catch (error) {
    tps_control_error.value = error instanceof Error ? error.message : 'Не удалось переключить Face.'
  } finally {
    command_busy.value = false
  }
}


async function run_tps_control(operation: 'left' | 'right' | 'up' | 'down' | 'activate' | 'park'): Promise<void> {
  const device = selected_instrument_device.value
  if (!is_connected.value || !device || !device.enabled || command_busy.value || manual_busy.value
    || config_busy.value || running_cycle_id.value) return
  const requires_aiming = ['left', 'right', 'up', 'down'].includes(operation)
  if (operation === 'activate' && !selected_tps_capabilities.value.activation) {
    tps_control_error.value = 'Выбранный драйвер не объявляет поддержку активации.'
    return
  }
  if (operation === 'park' && !selected_tps_capabilities.value.parking) {
    tps_control_error.value = 'Выбранный драйвер не объявляет поддержку парковки.'
    return
  }
  if (requires_aiming && !selected_tps_capabilities.value.aiming) {
    tps_control_error.value = 'Выбранный драйвер не объявляет поддержку пошагового наведения.'
    return
  }
  const step = Number(tps_control_step.value)
  if (requires_aiming && (!Number.isFinite(step) || step < 0.001 || step > 5)) {
    tps_control_error.value = 'Шаг должен быть в диапазоне от 0,001° до 5°.'
    return
  }
  if (operation === 'park' && !window.confirm('Повернуть тахеометр в нулевые угловые координаты Hz=0°, V=0°?')) return
  command_busy.value = true
  tps_control_running.value = true
  tps_control_error.value = ''
  tps_control_message.value = ''
  try {
    const response = operation === 'activate'
      ? await activate_station_telescope(connection.value, device.id)
      : operation === 'park'
        ? await park_station_telescope(connection.value, device.id)
        : await aim_station_telescope(connection.value, device.id,
          operation === 'left' ? -step : operation === 'right' ? step : 0,
          operation === 'up' ? -step : operation === 'down' ? step : 0)
    const payload = response as { ok?: boolean; result?: { ok?: boolean; verified?: boolean; after_rad?: number[]; parked_downward?: boolean; robotics_activated?: boolean } } | null
    if (!payload || payload.ok !== true || payload.result?.ok !== true) {
      throw new Error('Field_Node не подтвердил успешное выполнение команды.')
    }
    if (operation === 'park' && payload.result.parked_downward !== true) {
      throw new Error('Field_Node не подтвердил парковку тахеометра.')
    }
    if (requires_aiming && payload.result.verified !== true) {
      throw new Error('Прибор не подтвердил достижение целевого угла. Следующий шаг заблокирован до проверки.')
    }
    if (Array.isArray(payload.result.after_rad)) tps_control_last_angles.value = payload.result.after_rad
    tps_control_message.value = operation === 'park'
      ? 'Поворот в нулевые координаты подтверждён Field_Node.'
      : operation === 'activate'
        ? payload.result.robotics_activated === false
          ? 'Команда принята: дополнительная активация для этого профиля не требуется.'
          : 'Активация подтверждена Field_Node.'
        : `Выполнен и проверен один шаг ${step}°. Для следующего шага нажмите кнопку ещё раз.`
  } catch (error) {
    tps_control_error.value = error instanceof Error ? error.message : 'Не удалось управлять тахеометром.'
  } finally {
    tps_control_running.value = false
    command_busy.value = false
    if (operation === 'park') await refresh_tps_face()
  }
}

async function start_cycle(cycle: StationCycle): Promise<void> {
  if (running_cycle_id.value || manual_busy.value || command_busy.value || config_busy.value) return
  running_cycle_id.value = cycle.id
  connection_error.value = ''
  action_message.value = ''
  cycle_outcome.value = null
  cycle_refresh_warning.value = ''
  try {
    const response = await run_station_cycle(connection.value, cycle.id)
    cycle_outcome.value = response.result
    operation_result.value = response.result
    operation_result_title.value = `Результат запуска цикла: ${cycle.name}`
    operation_result_is_console.value = false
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

async function save_cycle_schedule(cycle: StationCycle): Promise<void> {
  if (manual_busy.value || running_cycle_id.value || command_busy.value || config_busy.value) return
  const draft = schedule_drafts.value[cycle.id]
  if (!draft) return
  if (Boolean(draft.start_time) !== Boolean(draft.end_time)) {
    connection_error.value = 'Для временного окна заполните время начала и окончания вместе.'
    return
  }
  if (Boolean(draft.start_date) !== Boolean(draft.end_date)) {
    connection_error.value = 'Для диапазона дней заполните день начала и окончания вместе.'
    return
  }
  const schedule = {
    enabled: draft.enabled,
    ...(draft.start_time && draft.end_time
      ? { start_time: draft.start_time, end_time: draft.end_time } : {}),
    ...(draft.start_date && draft.end_date
      ? { start_date: draft.start_date, end_date: draft.end_date } : {}),
  }
  manual_busy.value = true
  connection_error.value = ''
  action_message.value = ''
  try {
    const response = await patch_station_cycle(connection.value, cycle.id, { schedule })
    operation_result.value = unwrap_result(response)
    operation_result_title.value = `PATCH расписания: ${cycle.name}`
    operation_result_is_console.value = false
    const refreshed = await refresh_station(true)
    action_message.value = refreshed
      ? 'Расписание цикла сохранено.'
      : 'Расписание сохранено, но обновить данные станции не удалось.'
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : 'Не удалось сохранить расписание цикла.'
  } finally {
    manual_busy.value = false
  }
}

function show_config_sections(): void {
  set_operation_result('Список конфигураций станции', [
    { section: 'station', description: 'Общие параметры станции и API' },
    { section: 'connection', description: 'Исходящее соединение и синхронизация' },
    { section: 'wifi', description: 'Wi-Fi интерфейс станции' },
    { section: 'devices', description: 'Тахеометры и датчики' },
    { section: 'points', description: 'Контрольные точки' },
    { section: 'setups', description: 'Установки тахеометра' },
    { section: 'cycles', description: 'Циклы и расписания' },
  ])
}

function show_station_help(): void {
  set_operation_result('Справка — полевой режим GEOSYNC', [
    'Подключитесь к Wi-Fi станции, найдите её по mDNS или введите IP и Bearer-токен.',
    'Используйте команды станции для статуса, устройств, циклов, соединения, очереди и журналов.',
    'В разделе конфигурации выберите раздел, элемент и поле; новое значение вводится как JSON и отправляется через PATCH.',
    'Learn требует ручного наведения и подтверждения оператора. Measure single и запуск цикла выполняют реальные измерительные операции.',
    'Экспорт создаёт ZIP-архив данных. Удаление Measurements необратимо и требует отдельного подтверждения.',
    'Мобильное приложение не выполняет произвольные shell-команды и не управляет Docker на компьютере разработчика.',
  ], true)
}

function set_operation_result(title: string, result: unknown, console_output = false): void {
  operation_result_title.value = title
  operation_result.value = result
  operation_result_is_console.value = console_output
}

async function run_command(action: StationCommandAction, payload: Record<string, unknown>, title: string, console_output = false): Promise<void> {
  if (command_busy.value || manual_busy.value || running_cycle_id.value || config_busy.value) return
  command_busy.value = true
  connection_error.value = ''
  try {
    const response = await run_station_command(connection.value, action, payload)
    const result = unwrap_result(response)
    if (action === 'system_info') {
      const normalized = normalize_system_info(result)
      if (!normalized) throw new Error('Станция вернула некорректную системную информацию.')
      system.value = normalized
      set_operation_result(title, format_system_info_summary(normalized), true)
    } else if (action === 'logs' && typeof result === 'object' && result !== null && Array.isArray((result as Record<string, unknown>).lines)) {
      set_operation_result(title, ((result as Record<string, unknown>).lines as unknown[]).join('\n'), true)
    } else {
      set_operation_result(title, result, console_output)
    }
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : `Команда «${title}» не выполнена.`
  } finally {
    command_busy.value = false
  }
}

async function load_config_section(): Promise<void> {
  if (config_busy.value || command_busy.value || manual_busy.value || running_cycle_id.value || !is_connected.value) return
  config_busy.value = true
  config_message.value = ''
  connection_error.value = ''
  try {
    config_section_data.value = await read_station_config_section(connection.value, config_section.value)
    config_item_id.value = config_entries.value[0]?.id ?? ''
    config_field.value = config_field_options.value[0] ?? ''
    update_config_value()
    config_message.value = `Раздел «${config_section.value}» загружен.`
    set_operation_result(`Конфигурация: ${config_section.value}`, config_section_data.value)
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : 'Не удалось загрузить конфигурацию.'
  } finally {
    config_busy.value = false
  }
}

function update_config_value(): void {
  const entry = selected_config_entry.value
  if (!entry || !config_field.value) { config_patch_value.value = '{}'; return }
  let value: unknown = entry.value
  for (const part of config_field.value.split('.')) {
    if (typeof value !== 'object' || value === null || !(part in value)) { value = undefined; break }
    value = (value as Record<string, unknown>)[part]
  }
  config_patch_value.value = value === undefined ? 'null' : JSON.stringify(value, null, 2)
}

function config_item_changed(): void {
  config_field.value = config_field_options.value[0] ?? ''
  update_config_value()
}

async function save_config_patch(): Promise<void> {
  if (config_busy.value || command_busy.value || manual_busy.value || running_cycle_id.value || !config_field.value) return
  const needs_item = ['devices', 'points', 'cycles', 'setups'].includes(config_section.value)
  if (needs_item && !config_item_id.value) { connection_error.value = `Для раздела ${config_section.value} выберите элемент.`; return }
  let value: unknown
  try { value = JSON.parse(config_patch_value.value) } catch (error) {
    connection_error.value = error instanceof Error ? `Некорректный JSON: ${error.message}` : 'Некорректный JSON.'
    return
  }
  const patch: Record<string, unknown> = {}
  const parts = config_field.value.split('.')
  let target = patch
  for (const part of parts.slice(0, -1)) { target[part] = {}; target = target[part] as Record<string, unknown> }
  target[parts[parts.length - 1]] = value
  config_busy.value = true
  connection_error.value = ''
  config_message.value = ''
  const title = `PATCH ${config_section.value}${config_item_id.value ? `/${config_item_id.value}` : ''} — ${config_field.value}`
  try {
    const result = await patch_station_config(connection.value, config_section.value, patch, needs_item ? config_item_id.value : undefined)
    config_message.value = 'Изменение сохранено и проверено станцией.'
    await refresh_station()
    config_busy.value = false
    await load_config_section()
    config_message.value = 'Изменение сохранено и проверено станцией.'
    set_operation_result(title, unwrap_result(result))
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : 'Не удалось изменить конфигурацию.'
  } finally {
    config_busy.value = false
  }
}

async function load_recent_data(): Promise<void> {
  const limit = Number.parseInt(recent_limit.value, 10)
  if (!Number.isFinite(limit) || limit < 1 || limit > 1000) { connection_error.value = 'Количество записей должно быть от 1 до 1000.'; return }
  if (command_busy.value || config_busy.value || manual_busy.value || running_cycle_id.value) return
  command_busy.value = true
  connection_error.value = ''
  try {
    const data = await read_station_recent_data(connection.value, limit, recent_kind.value || undefined)
    recent_records.value = [...data.records].reverse()
    set_operation_result(`Последние данные станции (${data.count})`, data.records)
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : 'Не удалось загрузить последние данные.'
  } finally { command_busy.value = false }
}

async function export_station_data(): Promise<void> {
  if (command_busy.value || config_busy.value || manual_busy.value || running_cycle_id.value) return
  command_busy.value = true
  connection_error.value = ''
  try { set_operation_result('Экспорт данных', await download_station_export(connection.value), true) }
  catch (error) { connection_error.value = error instanceof Error ? error.message : 'Не удалось экспортировать данные.' }
  finally { command_busy.value = false }
}

async function clear_station_measurements(): Promise<void> {
  if (!window.confirm('Удалить ВСЕ сохранённые Measurements на станции и записи, ожидающие синхронизации? Операция необратима.')) return
  if (command_busy.value || config_busy.value || manual_busy.value || running_cycle_id.value) return
  command_busy.value = true
  connection_error.value = ''
  try {
    const result = await delete_station_measurements(connection.value)
    set_operation_result('Удаление всех Measurements', unwrap_result(result))
    await refresh_station()
  } catch (error) { connection_error.value = error instanceof Error ? error.message : 'Не удалось удалить Measurements.' }
  finally { command_busy.value = false }
}

function manual_atr_failed_face(message: string): 'face_i' | 'face_ii' | null {
  const value = message.toLowerCase().replaceAll('-', '_')
  if (value.includes('face_ii') || value.includes('face ii')) return 'face_ii'
  if (value.includes('face_i') || value.includes('face i')) return 'face_i'
  return null
}

async function confirm_manual_learn_without_atr(face: 'face_i' | 'face_ii'): Promise<void> {
  if (manual_busy.value || command_busy.value || running_cycle_id.value) return
  const label = face === 'face_i' ? 'Face I' : 'Face II'
  if (!window.confirm(`Переведите тахеометр на ${label}, вручную наведитесь точно на центр отражателя и подтвердите Learn без ATR. Прибор должен быть неподвижен.`)) return
  manual_busy.value = true
  connection_error.value = ''
  try {
    const response = await learn_station_point(connection.value, selected_device_id.value, {
      point_id: selected_point_id.value.trim(), setup_id: selected_setup_id.value,
      face_mode: face, use_atr: false, operator_confirmed_manual_aim: true,
      ...(learn_point_name.value.trim() ? { point_name: learn_point_name.value.trim() } : {}),
      ...(learn_numeric_id.value.trim() ? { numeric_id: Number(learn_numeric_id.value) } : {}),
      ...(learn_create_if_missing.value ? { create_if_missing: true } : {}),
    })
    set_operation_result(`Learn · ${label} без ATR`, unwrap_result(response))
    manual_learn_failed_face.value = null
    await refresh_station()
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : 'Ручной Learn без ATR не выполнен.'
    manual_learn_failed_face.value = face
  } finally { manual_busy.value = false }
}

async function run_manual_operation(operation: 'learn' | 'measure'): Promise<void> {
  if (manual_busy.value || running_cycle_id.value || command_busy.value || config_busy.value) return
  if (!selected_device_id.value || !selected_setup_id.value || (operation === 'measure' && !selected_point_id.value.trim())) {
    connection_error.value = 'Выберите тахеометр, Point ID и установку.'
    return
  }
  let point_id = selected_point_id.value.trim()
  let create_point = learn_create_if_missing.value
  if (operation === 'learn' && !point_id) {
    point_id = `P-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`
    selected_point_id.value = point_id
    create_point = true
  }
  if (operation === 'learn' && !learn_point_name.value.trim()) {
    connection_error.value = 'Для Learn укажите название точки.'
    return
  }
  const selected_tps = devices.value.find(device => device.id === selected_device_id.value)
  if (operation === 'learn' && selected_tps && is_kolida_device(selected_tps)
      && !manual_use_atr.value && manual_face_mode.value === 'per_point_two_face') {
    connection_error.value = 'Ручной Learn без ATR подтверждается отдельно для одного круга. Выберите Face I или Face II.'
    return
  }
  if (operation === 'learn' && !window.confirm('Перед запуском вручную наведите тахеометр на отражатель. Нажмите OK, когда прибор готов к Learn. Ручной Learn не выполняет парковку.')) return
  if (learn_numeric_id.value.trim() && (!Number.isInteger(Number(learn_numeric_id.value)) || Number(learn_numeric_id.value) <= 0)) {
    connection_error.value = 'Numeric ID должен быть положительным целым числом.'
    return
  }
  manual_busy.value = true
  connection_error.value = ''
  manual_learn_failed_face.value = null
  action_message.value = ''
  operation_result.value = null
  operation_result_is_console.value = false
  try {
    const response = operation === 'learn'
      ? await learn_station_point(connection.value, selected_device_id.value, {
        point_id,
        setup_id: selected_setup_id.value,
        face_mode: manual_face_mode.value,
        use_atr: manual_use_atr.value,
        ...(selected_tps && is_kolida_device(selected_tps) && !manual_use_atr.value ? { operator_confirmed_manual_aim: true } : {}),
        ...(learn_point_name.value.trim() ? { point_name: learn_point_name.value.trim() } : {}),
        ...(learn_numeric_id.value.trim() ? { numeric_id: Number(learn_numeric_id.value) } : {}),
        ...(create_point ? { create_if_missing: true } : {}),
      })
      : await measure_station_point(connection.value, selected_device_id.value, {
        point_ids: [point_id],
        setup_id: selected_setup_id.value,
        face_mode: manual_face_mode.value,
        use_atr: manual_use_atr.value,
        allow_single_face: true,
      })
    set_operation_result(operation === 'learn' ? 'Результат Learn' : 'Результат Measure single', unwrap_result(response))
    await refresh_station()
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : 'Операция с тахеометром не выполнена.'
    if (operation === 'learn' && manual_use_atr.value && selected_tps && is_kolida_device(selected_tps)) {
      manual_learn_failed_face.value = manual_atr_failed_face(connection_error.value)
    }
  } finally {
    manual_busy.value = false
  }
}

async function clear_station_logs(): Promise<void> {
  if (!window.confirm('Очистить текущий журнал станции и все ротированные файлы station.log? Операция необратима.')) return
  if (manual_busy.value || running_cycle_id.value || command_busy.value || config_busy.value) return
  manual_busy.value = true
  connection_error.value = ''
  try {
    const result = await run_station_command(connection.value, 'clear_logs', {})
    set_operation_result('Очистка журналов', unwrap_result(result))
    action_message.value = 'Журналы станции очищены.'
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : 'Не удалось очистить журналы станции.'
  } finally { manual_busy.value = false }
}

async function load_station_log(): Promise<void> {
  if (manual_busy.value || running_cycle_id.value || command_busy.value || config_busy.value) return
  const lines = Number.parseInt(log_lines.value, 10)
  if (!Number.isFinite(lines) || lines < 1 || lines > 1000) { connection_error.value = 'Количество строк журнала должно быть от 1 до 1000.'; return }
  manual_busy.value = true
  connection_error.value = ''
  try {
    const result = await read_station_logs(connection.value, lines)
    set_operation_result('Журнал станции', result, true)
  } catch (error) {
    connection_error.value = error instanceof Error ? error.message : 'Не удалось получить журнал станции.'
  } finally {
    manual_busy.value = false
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
          :disabled="is_loading || manual_busy || command_busy || config_busy || !!running_cycle_id"
          @click="refresh_station(true)"
        >
          Обновить
        </button>
        <button v-if="is_connected" class="btn" :disabled="is_loading || manual_busy || command_busy || config_busy || !!running_cycle_id" @click="disconnect_station()">
          Отключиться
        </button>
      </template>
    </PageHeader>

    <form v-if="!is_connected" class="panel connection-panel" @submit.prevent="refresh_station()">
      <h2>Подключение к узлу</h2>
      <p class="muted">
        Сначала подключитесь в настройках телефона к Wi-Fi сети станции. Затем найдите станцию по mDNS
        или укажите её IP-адрес вручную и введите Bearer-токен станции.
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
          @input="connection.api_base_url = undefined; connection.token = ''"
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

      <nav class="station-tabs" aria-label="Разделы мобильного оператора">
        <button class="btn" :class="{ 'btn-primary': active_station_tab === 'operation' }" @click="active_station_tab = 'operation'">Работа со станцией</button>
        <button class="btn" :class="{ 'btn-primary': active_station_tab === 'resection' }" @click="active_station_tab = 'resection'">Расчёт стояния</button>
        <button class="btn" :class="{ 'btn-primary': active_station_tab === 'config' }" @click="active_station_tab = 'config'">Конфигурация и данные</button>
      </nav>

      <template v-if="active_station_tab === 'operation'">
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

      <section class="panel system-panel">
        <div class="system-panel-heading">
          <div>
            <h2>Информация о системе</h2>
            <p class="muted">Сведения об операционной системе и ресурсах станции</p>
          </div>
          <span class="system-collected">Обновлено: {{ format_system_timestamp(system?.collected_at) }}</span>
        </div>

        <section class="system-group">
          <h3>Операционная система</h3>
          <dl class="system-list">
            <div><dt>Система</dt><dd>{{ system_os?.name || '—' }}</dd></div>
            <div><dt>Версия ядра</dt><dd>{{ system_os?.kernel_release || '—' }}</dd></div>
            <div><dt>Архитектура</dt><dd>{{ system_os?.architecture || '—' }}</dd></div>
            <div><dt>Имя узла</dt><dd>{{ system_os?.hostname || '—' }}</dd></div>
            <div><dt>Версия Python</dt><dd>{{ system_runtime?.python_version || '—' }}</dd></div>
            <div><dt>PID процесса</dt><dd>{{ system_runtime?.pid ?? '—' }}</dd></div>
          </dl>
        </section>

        <section class="system-group">
          <h3>Время и процессор</h3>
          <dl class="system-list">
            <div><dt>Время работы (дд:чч:мм:сс)</dt><dd class="system-value-mono">{{ format_uptime(system_runtime?.uptime_seconds) }}</dd></div>
            <div><dt>Количество CPU</dt><dd>{{ system_runtime?.cpu_count ?? '—' }}</dd></div>
            <div><dt>Средняя нагрузка (1 / 5 / 15 мин)</dt><dd>{{ format_load_average(system_runtime?.load_average_1_5_15) }}</dd></div>
          </dl>
        </section>

        <section class="system-group">
          <h3>Оперативная память</h3>
          <dl class="system-list">
            <div><dt>Всего</dt><dd>{{ format_bytes(system_memory?.total_bytes) }}</dd></div>
            <div><dt>Используется</dt><dd>{{ format_bytes(system_memory?.used_bytes) }} <span class="system-inline-muted">({{ format_percent(system_memory?.used_bytes, system_memory?.total_bytes) }})</span></dd></div>
            <div><dt>Свободно / доступно</dt><dd>{{ format_bytes(system_memory?.available_bytes) }} <span class="system-inline-muted">({{ format_percent(system_memory?.available_bytes, system_memory?.total_bytes) }})</span></dd></div>
          </dl>
        </section>

        <section class="system-group">
          <h3>Хранилище данных</h3>
          <dl class="system-list">
            <div><dt>Каталог</dt><dd>{{ system_filesystem?.path || '—' }}</dd></div>
            <div><dt>Объём</dt><dd>{{ format_bytes(system_filesystem?.total_bytes) }}</dd></div>
            <div><dt>Занято</dt><dd>{{ format_bytes(system_filesystem?.used_bytes) }} <span class="system-inline-muted">({{ format_percent(system_filesystem?.used_bytes, system_filesystem?.total_bytes) }})</span></dd></div>
            <div><dt>Свободно</dt><dd>{{ format_bytes(system_filesystem?.free_bytes) }} <span class="system-inline-muted">({{ format_percent(system_filesystem?.free_bytes, system_filesystem?.total_bytes) }})</span></dd></div>
          </dl>
        </section>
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
              <JsonTreeViewer :value="point" />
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
              <JsonTreeViewer :value="setup" />
            </details>
          </li>
        </ul>
      </section>

      <section class="panel tps-launch-panel" v-if="instrument_devices.length">
        <h2>Управление тахеометром</h2>
        <label>
          Выбранный тахеометр
          <select v-model="selected_device_id" :disabled="command_busy || manual_busy || !!running_cycle_id">
            <option value="">Выберите тахеометр</option>
            <option v-for="device in instrument_devices" :key="device.id" :value="device.id" :disabled="!device.enabled">
              {{ device.name }} · {{ device.id }}{{ device.enabled ? '' : ' (отключён)' }}
            </option>
          </select>
        </label>
        <p v-if="tps_selection_required" class="muted" role="status">
          Найдено несколько тахеометров. Выберите нужный прибор вручную — приложение не будет отправлять команды на первый COM-порт автоматически.
        </p>
        <div class="button-row">
          <button class="btn btn-primary" type="button" :disabled="!selected_instrument_device?.enabled || command_busy || manual_busy" @click="open_tps_remote">Ручное управление</button>
          <button v-if="selected_tps_capabilities.parking" class="btn btn-danger" type="button"
            :disabled="!selected_instrument_device?.enabled || command_busy || manual_busy || !!running_cycle_id"
            @click="run_tps_control('park')">Парковка</button>
        </div>
        <label v-if="selected_tps_capabilities.autoActivation" class="check-field">
          <input type="checkbox" :checked="selected_instrument_device?.options?.auto_activate === true"
            :disabled="command_busy || !selected_instrument_device?.enabled"
            @change="set_tps_auto_activation(($event.target as HTMLInputElement).checked)" />
          Автоматическая активация GeoCOM
        </label>
        <p v-else-if="selected_instrument_device?.driver === 'kolida_kts591'" class="muted">Для Kolida KTS-591 автоматическая активация GeoCOM не требуется.</p>
      </section>
      <Teleport to="body">
      <div v-if="tps_remote_open" class="tps-modal-backdrop" role="presentation" @click.self="tps_remote_open = false" @keydown.esc="tps_remote_open = false">
      <section class="panel tps-control-panel tps-control-modal" role="dialog" aria-modal="true" aria-label="Ручное управление тахеометром">
        <div class="tps-modal-heading"><h2>Пульт управления тахеометром</h2><button class="btn" type="button" aria-label="Закрыть пульт" @click="tps_remote_open = false">✕</button></div>
        <dl class="station-context">
          <dt>Драйвер</dt><dd>{{ selected_instrument_driver?.name ?? selected_instrument_device?.driver ?? 'Неизвестен' }}</dd>
          <dt>Связь со станцией</dt><dd>Установлена</dd>
          <dt>Состояние прибора</dt><dd>Не предоставляется текущим API</dd>
        </dl>
        <section class="tps-face-control" aria-label="Сторона трубы">
          <div><strong>Текущий Face:</strong>
            <span>{{ tps_current_face === 'face_i' ? 'Face I' : tps_current_face === 'face_ii' ? 'Face II' : 'не определён' }}</span>
          </div>
          <div class="button-row">
            <button class="btn" type="button" :disabled="tps_face_busy || command_busy || manual_busy" @click="refresh_tps_face">Обновить Face</button>
            <button class="btn" type="button" :class="{ 'btn-primary': tps_current_face === 'face_i' }"
              :disabled="tps_face_busy || command_busy || manual_busy || tps_current_face === 'face_i'"
              @click="change_tps_face('face_i')">Face I</button>
            <button class="btn" type="button" :class="{ 'btn-primary': tps_current_face === 'face_ii' }"
              :disabled="tps_face_busy || command_busy || manual_busy || tps_current_face === 'face_ii'"
              @click="change_tps_face('face_ii')">Face II</button>
          </div>
        </section>
        <div class="button-row">
          <button class="btn btn-danger" type="button"
        </div>
        <label>
          Шаг одного нажатия, градусы
          <input v-model="tps_control_step" type="number" min="0.001" max="5" step="0.001"
            inputmode="decimal" :disabled="command_busy" aria-label="Угол одного шага наведения в градусах" />
          <small>0,001–5°. Одно нажатие отправляет одну позиционную команду. Удержание не повторяет её.</small>
        </label>
        <div class="tps-remote-pad" aria-label="Пошаговое управление наведением">
          <span></span>
          <button class="btn" type="button" :disabled="!selected_instrument_device?.enabled || !selected_tps_capabilities.aiming || !tps_step_is_valid || command_busy || manual_busy || !!running_cycle_id" aria-label="Наклон вверх" @click="run_tps_control('up')">▲</button>
          <span></span>
          <button class="btn" type="button" :disabled="!selected_instrument_device?.enabled || !selected_tps_capabilities.aiming || !tps_step_is_valid || command_busy || manual_busy || !!running_cycle_id" aria-label="Поворот влево" @click="run_tps_control('left')">◀</button>
          <span class="tps-remote-center">ШАГ</span>
          <button class="btn" type="button" :disabled="!selected_instrument_device?.enabled || !selected_tps_capabilities.aiming || !tps_step_is_valid || command_busy || manual_busy || !!running_cycle_id" aria-label="Поворот вправо" @click="run_tps_control('right')">▶</button>
          <span></span>
          <button class="btn" type="button" :disabled="!selected_instrument_device?.enabled || !selected_tps_capabilities.aiming || !tps_step_is_valid || command_busy || manual_busy || !!running_cycle_id" aria-label="Наклон вниз" @click="run_tps_control('down')">▼</button>
          <span></span>
        </div>
        <div class="button-row">
          <button class="btn" type="button" :disabled="!selected_instrument_device?.enabled || !selected_tps_capabilities.activation || command_busy || manual_busy || !!running_cycle_id" @click="run_tps_control('activate')">Активировать прибор</button>
          <button class="btn btn-danger" type="button" :disabled="!selected_instrument_device?.enabled || !selected_tps_capabilities.parking || command_busy || manual_busy || !!running_cycle_id" @click="run_tps_control('park')">Парковка</button>
        </div>
        <p v-if="tps_control_running" class="muted" role="status">Ожидание подтверждения от тахеометра…</p>
        <p v-if="tps_control_message" class="notice" role="status">{{ tps_control_message }}</p>
        <p v-if="tps_control_error" class="notice notice-error" role="alert">{{ tps_control_error }}</p>
        <dl v-if="tps_control_last_angles" class="station-context">
          <dt>Последний подтверждённый Hz</dt><dd>{{ tps_control_last_angles[0].toFixed(6) }} рад</dd>
          <dt>Последний подтверждённый V</dt><dd>{{ tps_control_last_angles[1].toFixed(6) }} рад</dd>
        </dl>
        <p v-if="!selected_instrument_driver && !selected_tps_capabilities.aiming" class="muted">Field_Node не сообщил возможности драйвера. Команды разрешаются только для явно поддерживаемых моделей.</p>
      </section>
      </div>
      </Teleport>

      <section class="panel manual-operations" v-if="instrument_devices.length">
        <h2>Ручные операции с тахеометром</h2>
        <div class="manual-fields">
          <label>
            Тахеометр
            <select v-model="selected_device_id">
              <option value="">Выберите тахеометр</option>
              <option v-for="device in instrument_devices" :key="device.id" :value="device.id" :disabled="!device.enabled">
                {{ device.name }} · {{ device.id }}{{ device.enabled ? '' : ' (отключён)' }}
              </option>
            </select>
          </label>
          <label>
            Point ID
            <input v-model="selected_point_id" list="station-point-ids" placeholder="Выберите или введите Point ID" />
            <datalist id="station-point-ids">
              <option v-for="point in points" :key="point.id" :value="point.id">
                {{ typeof point.name === 'string' ? point.name : point.id }}
              </option>
            </datalist>
          </label>
          <label>
            Название точки (для Learn)
            <input v-model="learn_point_name" type="text" placeholder="Название новой / существующей точки" />
          </label>
          <label>
            Numeric ID (необязательно)
            <input v-model="learn_numeric_id" type="number" min="1" step="1" />
          </label>
          <label class="atr-option">
            <input v-model="learn_create_if_missing" type="checkbox" />
            Создать точку, если Point ID ещё не существует
          </label>
          <label>
            Установка (Setup)
            <select v-model="selected_setup_id">
              <option v-for="setup in setups" :key="setup.id" :value="setup.id">
                {{ typeof setup.name === 'string' ? setup.name : setup.id }} · {{ setup.id }}
              </option>
            </select>
          </label>
          <label>
            Face mode
            <select v-model="manual_face_mode">
              <option value="face_i">Face I</option>
              <option value="face_ii">Face II</option>
              <option value="per_point_two_face">Оба круга</option>
            </select>
          </label>
        </div>
        <label class="atr-option">
          <input v-model="manual_use_atr" type="checkbox" />
          Использовать ATR для уточнения наведения
        </label>
        <div class="button-row">
          <button class="btn btn-primary" :disabled="manual_busy || command_busy || !!running_cycle_id || !selected_device_id || !selected_point_id || !selected_setup_id" @click="run_manual_operation('learn')">
            {{ manual_busy ? 'Выполняется…' : 'Learn — обучить точку' }}
          </button>
          <button class="btn" :disabled="manual_busy || command_busy || !!running_cycle_id || !selected_device_id || !selected_point_id || !selected_setup_id" @click="run_manual_operation('measure')">
            Measure single — измерить
          </button>
        </div>
        <div v-if="manual_learn_failed_face" class="notice notice-error">
          ATR не обнаружил цель на {{ manual_learn_failed_face === 'face_i' ? 'Face I' : 'Face II' }}.
          Вручную наведитесь на этот круг и подтвердите Learn без ATR.
          <button class="btn" :disabled="manual_busy || command_busy" @click="confirm_manual_learn_without_atr(manual_learn_failed_face)">
            Подтвердить ручной Learn · {{ manual_learn_failed_face === 'face_i' ? 'Face I' : 'Face II' }}
          </button>
        </div>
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
              <span>Расписание: {{ format_cycle_schedule(cycle) }}</span>
              <span>Следующий запуск: {{ format_next_run(cycle.id) }}</span>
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
            <details class="cycle-schedule-editor">
              <summary>Настроить расписание</summary>
              <div v-if="schedule_drafts[cycle.id]" class="schedule-fields">
                <label class="schedule-enabled">
                  <input v-model="schedule_drafts[cycle.id].enabled" type="checkbox" />
                  Расписание включено
                </label>
                <label>
                  Время начала
                  <input v-model="schedule_drafts[cycle.id].start_time" type="time" />
                </label>
                <label>
                  Время окончания
                  <input v-model="schedule_drafts[cycle.id].end_time" type="time" />
                </label>
                <label>
                  День начала месяца
                  <input v-model="schedule_drafts[cycle.id].start_date" type="text" placeholder="15.01.2026" />
                </label>
                <label>
                  День окончания месяца
                  <input v-model="schedule_drafts[cycle.id].end_date" type="text" placeholder="20.01.2026" />
                </label>
              </div>
              <p class="muted">Время задаётся по локальным часам станции: начало включительно, окончание не включительно; окно может проходить через полночь. Даты повторяются каждый месяц, используется номер дня. Заполните обе границы выбранного ограничения.</p>
              <button class="btn" :disabled="manual_busy || command_busy || config_busy || !!running_cycle_id" @click="save_cycle_schedule(cycle)">
                {{ manual_busy ? 'Сохранение…' : 'Сохранить расписание' }}
              </button>
            </details>
            <button
              class="btn"
              :disabled="!!running_cycle_id || manual_busy || command_busy || config_busy"
              @click="start_cycle(cycle)"
            >
              {{ running_cycle_id === cycle.id ? 'Выполняется…' : 'Запустить сейчас' }}
            </button>
          </li>
        </ul>
      </section>

      </template>

      <section v-if="active_station_tab === 'resection'" class="panel resection-panel">
        <div class="panel-heading">
          <h2>Расчёт стояния</h2>
          <button class="btn" :disabled="resection_busy || command_busy || config_busy || manual_busy || !!running_cycle_id" @click="load_learn_records()">
            {{ resection_busy ? 'Загрузка…' : 'Загрузить Learn' }}
          </button>
        </div>
        <p class="muted">Обратная пространственная засечка по фиксированным точкам. Для каждой точки выберите успешный Learn и введите известные координаты марки N/E/H. Высоты прибора и отражателя подставляются из сохранённых снимков, но их можно скорректировать.</p>
        <p class="muted">Нужны минимум три разные, не лежащие на одной линии точки с измеренным наклонным расстоянием. Углы используются в радианах Leica (V — зенитный угол). Расчёт выполняется в локальной системе координат проекта.</p>
        <div class="resection-rows">
          <div v-for="(row, index) in resection_rows" :key="row.id" class="resection-row">
            <strong>Фиксированная точка {{ index + 1 }}</strong>
            <label>Запись Learn
              <select v-model="row.event_id" @change="resection_record_changed(row)">
                <option value="">Выберите Learn</option>
                <option v-for="record in learn_records" :key="String(record.event_id)" :value="String(record.event_id)">
                  {{ record.point_name || record.point_id }} · {{ record.recorded_at || 'без даты' }}
                </option>
              </select>
            </label>
            <div class="resection-coordinate-grid">
              <label>N, м<input v-model="row.northing" type="number" step="any" /></label>
              <label>E, м<input v-model="row.easting" type="number" step="any" /></label>
              <label>H марки, м<input v-model="row.height" type="number" step="any" /></label>
              <label>Высота прибора, м<input v-model="row.instrument_height_m" type="number" min="0" step="any" /></label>
              <label>Высота отражателя, м<input v-model="row.reflector_height_m" type="number" min="0" step="any" /></label>
            </div>
            <button v-if="resection_rows.length > 3" class="btn btn-danger" @click="resection_rows = resection_rows.filter((item) => item.id !== row.id); resection_result = null">Удалить точку</button>
          </div>
        </div>
        <div class="button-row">
          <button class="btn" :disabled="resection_rows.length >= 10" @click="resection_rows.push(new_resection_row()); resection_result = null">Добавить точку</button>
          <button class="btn btn-primary" :disabled="resection_busy || command_busy || config_busy || manual_busy || !!running_cycle_id" @click="calculate_resection()">Рассчитать координаты</button>
        </div>
        <div v-if="resection_result" class="resection-result">
          <h3>Результат расчёта</h3>
          <dl class="record-meta">
            <div><dt>Northing (N), м</dt><dd>{{ resection_result.northing.toFixed(4) }}</dd></div>
            <div><dt>Easting (E), м</dt><dd>{{ resection_result.easting.toFixed(4) }}</dd></div>
            <div><dt>Высота станции (H), м</dt><dd>{{ resection_result.height.toFixed(4) }}</dd></div>
            <div><dt>Ориентировка zerodir, rad</dt><dd>{{ resection_result.zerodir_rad.toFixed(8) }}</dd></div>
            <div><dt>Ориентировка, град</dt><dd>{{ resection_result.zerodir_deg.toFixed(6) }}°</dd></div>
            <div><dt>СКО по невязкам, мм</dt><dd>{{ resection_result.rms_mm.toFixed(2) }}</dd></div>
          </dl>
          <label>Setup для записи результата
            <select v-model="selected_setup_id">
              <option v-for="setup in setups" :key="setup.id" :value="setup.id">{{ setup.name || setup.id }} · {{ setup.id }}</option>
            </select>
          </label>
          <button class="btn btn-primary" :disabled="!selected_setup_id || config_busy || command_busy || manual_busy" @click="apply_resection_to_setup()">Записать координаты в Setup через PATCH</button>
          <p class="muted">Перед записью проверьте результат и выбранный Setup. PATCH изменит только northing, easting, height и zerodir_rad; остальные параметры Setup сохранятся.</p>
        </div>
        <p v-if="resection_message" class="notice-warning" role="status">{{ resection_message }}</p>
      </section>

      <template v-if="active_station_tab === 'operation'">
      <section class="panel">
        <div class="panel-heading">
          <h2>Последние записи</h2>
          <button class="btn" :disabled="manual_busy || command_busy || config_busy || !!running_cycle_id" @click="load_station_log()">Показать журнал</button>
        </div>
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
            <JsonTreeViewer :value="record" />
          </details>
        </details>
      </section>

      </template>

      <template v-if="active_station_tab === 'config'">
      <section class="panel">
        <div class="panel-heading">
          <h2>Команды Control Desk</h2>
          <span class="muted">Без доступа к shell / Docker — только разрешённые операции HTTP API станции</span>
        </div>
        <label class="log-lines-control">Строк журнала (1–1000)
          <input v-model="log_lines" type="number" min="1" max="1000" />
        </label>
        <div class="command-grid">
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('devices', {}, 'Устройства')">Устройства</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('cycles', {}, 'Циклы и состояние')">Циклы</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('connection', {}, 'Исходящее соединение')">Исходящее соединение</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('queue', {}, 'Очередь синхронизации')">Очередь синхронизации</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('get_config', {}, 'Полная конфигурация станции')">Полная конфигурация</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="load_station_log()">Журнал станции</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('status', {}, 'Статус станции')">Статус станции</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('system_info', {}, 'Системная информация')">Система</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="show_config_sections()">Список конфигураций</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('recent_data', { limit: 50, kind: 'cycle' }, 'Последние циклы')">Последние циклы</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="run_command('recent_data', { limit: 50, kind: 'tps_observation' }, 'Последние TPS-наблюдения')">Последние TPS-наблюдения</button>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="show_station_help()">Справка</button>
        </div>
      </section>

      <section class="panel">
        <h2>Просмотр и изменение конфигурации (PATCH)</h2>
        <p class="muted">Поля загружаются из выбранного раздела станции. Изменения отправляются через PATCH API и проверяются конфигурацией Field_Node.</p>
        <div class="config-editor-grid">
          <label>Раздел
            <select v-model="config_section" @change="config_section_data = null; config_item_id = ''; config_field = ''">
              <option value="station">Station</option><option value="connection">Connection</option><option value="wifi">Wi-Fi</option>
              <option value="devices">Devices</option><option value="points">Points</option><option value="setups">Setups</option><option value="cycles">Cycles</option>
            </select>
          </label>
          <button class="btn" :disabled="config_busy || command_busy || manual_busy || !!running_cycle_id" @click="load_config_section()">{{ config_busy ? 'Загрузка…' : 'Загрузить поля' }}</button>
          <label v-if="['devices','points','setups','cycles'].includes(config_section)">Элемент
            <select v-model="config_item_id" @change="config_item_changed()">
              <option v-for="entry in config_entries" :key="entry.id" :value="entry.id">{{ entry.id }}</option>
            </select>
          </label>
          <label>Поле
            <select v-model="config_field" @change="update_config_value()">
              <option v-for="field in config_field_options" :key="field" :value="field">{{ field }}</option>
            </select>
          </label>
        </div>
        <p class="muted">{{ config_field_help }}</p>
        <label class="config-value-label">Новое значение (JSON)
          <textarea v-model="config_patch_value" rows="5" spellcheck="false" placeholder='Например: true, 300, "leica" или {"enabled":true}'></textarea>
        </label>
        <div class="button-row">
          <button class="btn btn-primary" :disabled="config_busy || command_busy || manual_busy || !!running_cycle_id || !config_field" @click="save_config_patch()">Применить PATCH</button>
          <span class="muted">Для вложенных полей, например schedule, указывайте полное JSON-значение объекта.</span>
        </div>
        <p v-if="config_message" class="notice-success">{{ config_message }}</p>
      </section>

      <section class="panel">
        <h2>Данные станции</h2>
        <div class="config-editor-grid">
          <label>Количество записей (1–1000)
            <input v-model="recent_limit" type="number" min="1" max="1000" />
          </label>
          <label>Тип записей (необязательно)
            <input v-model="recent_kind" list="station-record-kinds" placeholder="Все типы" />
            <datalist id="station-record-kinds"><option value="cycle" /><option value="tps_observation" /></datalist>
          </label>
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="load_recent_data()">Загрузить данные</button>
        </div>
        <div class="button-row data-maintenance">
          <button class="btn" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="export_station_data()">{{ command_busy ? 'Выполняется…' : 'Скачать полный архив данных' }}</button>
          <button class="btn btn-danger" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="clear_station_measurements()">Удалить все Measurements…</button>
          <button class="btn btn-danger" :disabled="command_busy || manual_busy || config_busy || !!running_cycle_id" @click="clear_station_logs()">Очистить логи…</button>
        </div>
        <p class="muted">Экспорт создаёт ZIP-архив данных станции. Удаление Measurements очищает историю измерений и очередь отправки, не затрагивая конфигурацию и архивы. Очистка логов удаляет текущий и ротированные station.log.</p>
      </section>
      </template>
    </template>

    <StationResultPanel
      v-if="operation_result !== null"
      :title="operation_result_title"
      :result="operation_result"
      :console_output="operation_result_is_console"
    />
  </section>
</template>

<style scoped>
.connection-panel { display: grid; gap: 12px; width:100%; max-width:560px; min-width:0; box-sizing:border-box; }
.connection-panel > *, .panel, .config-editor-grid, .config-editor-grid > *, .command-grid > * { min-width:0; max-width:100%; box-sizing:border-box; }
.connection-panel input, .config-editor-grid input, .config-editor-grid select, .config-editor-grid textarea { width:100%; min-width:0; max-width:100%; box-sizing:border-box; }
.log-lines-control { display: flex; align-items: center; gap: 8px; margin: 8px 0; font-size: 13px; }
.log-lines-control input { width: 90px; }
.station-tabs { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 8px; margin: 12px 0; }
.command-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 8px; }
.resection-rows { display: grid; gap: 12px; margin: 12px 0; }
.resection-row { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--border); border-radius: 10px; }
.resection-row > label, .resection-result > label { display: grid; gap: 5px; font-weight: 600; }
.resection-coordinate-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(125px, 1fr)); gap: 8px; }
.resection-coordinate-grid label { display: grid; gap: 5px; font-size: 13px; }
.resection-result { display: grid; gap: 10px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); }
.config-editor-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); align-items: end; gap: 10px; }
.config-editor-grid label, .config-value-label { display: grid; gap: 5px; font-weight: 600; }
.config-value-label { margin: 12px 0; }
.config-value-label textarea { width: 100%; min-height: 110px; font-family: var(--font-mono, monospace); }
.data-maintenance { margin-top: 12px; }
.btn-danger { color: var(--danger-text); border-color: var(--danger-text); }
.manual-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
.manual-fields label { display: grid; gap: 5px; font-weight: 600; }
.atr-option { display: flex; align-items: center; gap: 8px; margin: 12px 0; }
.panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.cycle-schedule-editor { grid-column: 1 / -1; display: grid; gap: 10px; min-width: 0; }
.schedule-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.schedule-fields label { display: grid; gap: 5px; font-size: 13px; }
.schedule-fields .schedule-enabled { display: flex; align-items: center; gap: 7px; }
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
 .manager-list, .system-list, .record-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 10px 18px; }
.system-panel { min-width: 0; }
.system-panel-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.system-panel-heading h2 { margin: 0; }
.system-panel-heading p { margin: 4px 0 0; }
.system-collected, .system-inline-muted { color: var(--text-secondary); font-size: 12px; }
.system-group { min-width: 0; margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--border); }
.system-group h3 { margin: 0 0 10px; font-size: 13px; }
.system-list > div { min-width: 0; padding: 8px 10px; border: 1px solid var(--border); border-radius: 9px; background: var(--surface-alt); }
.system-list dd { overflow-wrap: anywhere; }
.system-value-mono { font-variant-numeric: tabular-nums; font-weight: 650; letter-spacing: .04em; }
dl { margin: 12px 0 0; }
dt { color: var(--text-secondary); font-size: 12px; }
dd { margin: 2px 0 0; overflow-wrap: anywhere; }
.cycle-list { display: grid; gap: 8px; padding: 0; list-style: none; }
.cycle-list li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 12px; padding: 10px 0; border-top: 1px solid var(--border); }
.cycle-copy { display: grid; grid-column: 1; grid-row: 1; gap: 2px; min-width: 0; }
.cycle-list li > button { grid-column: 2; grid-row: 1; }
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
  .station-summary, .nearby-stations li { align-items: flex-start; flex-direction: column; }
  .connection-panel, .panel { width:100%; min-width:0; }
  .config-editor-grid { grid-template-columns:minmax(0,1fr); }
  .config-editor-grid > label, .config-editor-grid > button { min-width:0; width:100%; }
  .cycle-list li { grid-template-columns: minmax(0, 1fr); }
  .cycle-list li > button { grid-column: 1; grid-row: auto; }
  .cycle-list .btn { width: 100%; }
}
.tps-launch-panel { display:grid; gap:12px; }
.tps-launch-panel label { display:grid; gap:6px; }
.tps-modal-backdrop { position:fixed; inset:0; z-index:2000; display:grid; place-items:center; padding:20px; background:rgba(10,18,28,.58); }
.tps-control-modal { width:min(560px, 100%); max-height:min(90vh, 820px); overflow:auto; background:var(--surface, #fff); box-shadow:0 20px 70px rgba(0,0,0,.32); border-radius:16px; padding:22px; }
.tps-modal-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.tps-modal-heading h2 { margin:0; }
.tps-control-panel { display: grid; gap: 12px; min-width: 0; }
.tps-control-panel label { display: grid; gap: 6px; }
.tps-control-panel input, .tps-control-panel select { width: 100%; min-width: 0; }
.tps-control-panel small { color: var(--text-secondary); }
.tps-remote-pad { display: grid; grid-template-columns: repeat(3, minmax(48px, 1fr)); gap: 8px; width: min(100%, 260px); margin: 0 auto; align-items: center; }
.tps-remote-pad .btn { min-height: 52px; font-size: 20px; touch-action: manipulation; }
.tps-remote-center { text-align: center; font-size: 10px; font-weight: 700; color: var(--text-secondary); letter-spacing: .08em; }
.tps-control-panel .btn-danger { background: var(--danger, #a83232); color: white; }
</style>
