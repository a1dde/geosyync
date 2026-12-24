<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '@/components/page_header.vue'
import JsonTreeViewer from '@/components/json_tree_viewer.vue'
import StationResultPanel from '@/components/station_result_panel.vue'
import CompactSelect from '@/components/compact_select.vue'
import {
  get_kolida_cycle_error, read_station_points, read_station_setups,
  is_kolida_device, choose_default_tps_device, read_station_devices, create_station_config_entry, create_station_device_config, patch_station_config,
  aim_station_telescope, position_station_telescope, park_station_telescope, read_station_telescope_face, set_station_telescope_face,
  read_station_status, reset_station_telescope_pending,
  delete_station_config_entry, reset_station_config,
  read_station_config_section, read_station_config_schema, read_station_config_references, read_station_device_drivers,
  type StationConfigSection, type StationDeviceDriver,
} from '@/api/station_client'
import { station_connected, station_connection } from '@/api/station_session'
import { publish_station_output } from '@/api/station_output'

const route = useRoute()

const props = withDefaults(defineProps<{
  section: StationConfigSection
  title: string
  device_kind?: 'tps' | 'sensor'
}>(), { device_kind: undefined })

const raw = ref<unknown>(null)
const config_schema = ref<Record<string, any> | null>(null)
const selected_id = ref('')
const field_path = ref('')
const pending_patch = ref<Record<string, unknown>>({})
const patch_json = ref('null')
const editor_text = ref('')
const editor_array = ref<string[]>([])
const editor_boolean = ref(false)
const editor_number = ref('')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const message = ref('')
const delete_dialog_open = ref(false)
const delete_setup_choice = ref(false)
const delete_target = ref<{ section: 'devices' | 'points' | 'cycles' | 'setups'; id: string } | null>(null)
const delete_impact = ref<string[]>([])
const creating = ref(false)
const create_id = ref('')
const create_name = ref('')
const create_cycle_type = ref<'leica' | 'sensors'>('leica')
const create_device_id = ref('')
const create_point_ids = ref<string[]>([])
const create_sensor_ids = ref<string[]>([])
const create_interval = ref('600')
const create_enabled = ref(false)
const create_face_mode = ref<'face_i' | 'face_ii' | 'per_point_two_face'>('per_point_two_face')
const create_point_learn_only = ref(true)
const create_point_northing = ref('')
const create_point_easting = ref('')
const create_point_height = ref('')
const create_point_target_height = ref('0')
const create_point_reflector_height = ref('0')
const create_point_lens_shift = ref('0')
const create_northing = ref('0')
const create_easting = ref('0')
const create_height = ref('0')
const create_device_kind = ref<'tps' | 'sensor'>('tps')
const create_driver = ref('')
const kolida_serial = ref('')
const create_auto_activate = ref(false)
const is_creating_kolida = computed(() => create_driver.value === 'kolida_kts591')
watch(create_driver, () => {
  kolida_serial.value = ''
  create_auto_activate.value = false
  if (is_creating_kolida.value) {
    create_connection_type.value = 'serial'
    create_baud.value = '9600'
  }
})
const create_connection_type = ref('serial')
const create_serial_port = ref('/dev/ttyUSB0')
const create_baud = ref('9600')
const create_bus_address = ref('1')
const create_host = ref('192.168.1.100')
const create_port = ref('10001')
const create_devices = ref<Record<string, unknown>[]>([])
const is_kolida_cycle = computed(() => create_cycle_type.value === 'leica'
  && create_devices.value.some(item => item.id === create_device_id.value && is_kolida_device(item)))
const create_points = ref<Record<string, unknown>[]>([])
const create_driver_catalog = ref<StationDeviceDriver[]>([])
const create_drivers_loading = ref(false)
const driver_catalog_error = ref('')
const tps_remote_open = ref(false)
const tps_step = ref('1')
const tps_target_hz = ref('0')
const tps_target_v = ref('0')
const tps_busy = ref(false)
const tps_message = ref('')
const tps_error = ref('')
const tps_last_angles = ref<number[] | null>(null)
const tps_current_face = ref<'face_i' | 'face_ii' | null>(null)
const tps_face_angles = ref<number[] | null>(null)
const tps_pending_command = ref(false)

type ConfigEntry = { id: string; label: string; value: Record<string, unknown> }
type FieldOption = { path: string; label: string }
type ConfigRow = { path: string; type: string; value: string }

// Editable paths are intentionally explicit and mirror Field_Node config models
// and shipped config examples. This prevents arbitrary/typo-prone path editing.
const FIELD_OPTIONS: Record<StationConfigSection, FieldOption[]> = {
  station: [
    ['station_id', 'Идентификатор станции'], ['station_name', 'Название станции'],
    ['data_dir', 'Каталог данных'], ['data_format', 'Формат данных'], ['log_level', 'Уровень логирования'],
    ['api_host', 'TCP API: адрес'], ['api_port', 'TCP API: порт'],
    ['http_api_host', 'HTTP API: адрес'], ['http_api_port', 'HTTP API: порт'],
    ['http_api_advertise_host', 'HTTP API: внешний адрес'], ['api_token', 'Токен API'],
    ['manager_restart_seconds', 'Перезапуск менеджера, сек.'], ['local_socket_path', 'Локальный socket'],
    ['config_version', 'Версия конфигурации'],
  ].map(([path, label]) => ({ path, label })),
  connection: [
    ['server_host', 'Адрес сервера'], ['server_port', 'Порт сервера'], ['server_token', 'Токен сервера'],
    ['server_reconnect_seconds', 'Интервал переподключения, сек.'], ['heartbeat_interval', 'Интервал heartbeat, сек.'],
  ].map(([path, label]) => ({ path, label })),
  wifi: [
    ['enabled', 'Wi-Fi включён'], ['interface', 'Сетевой интерфейс'], ['ssid', 'Имя сети (SSID)'],
    ['address', 'IP-адрес / маска'], ['channel', 'Канал'], ['country_code', 'Код страны'],
  ].map(([path, label]) => ({ path, label })),
  devices: [
    ['id', 'Идентификатор устройства'], ['kind', 'Тип устройства'], ['name', 'Название'], ['enabled', 'Устройство включено'], ['driver', 'Драйвер'],
    ['connection.type', 'Тип подключения'], ['connection.host', 'Адрес подключения'],
    ['connection.port', 'Порт подключения'], ['connection.serial_port', 'Последовательный порт'], ['connection.baud', 'Скорость порта'],
    ['connection.bus_address', 'Адрес устройства на шине'], ['connection.link_mode', 'Режим линии'],
    ['connection.tcp_host', 'TCP-адрес'], ['connection.tcp_port', 'TCP-порт'],
    ['options.protocol_profile', 'Профиль GeoCOM'], ['options.kolida_serial', 'Серийный номер Kolida KTS-591'],
    ['options.initialize', 'Инициализация при подключении'], ['options.auto_activate', 'Автоматическая активация прибора'], ['options.setup_id', 'Стояние по умолчанию'],
    ['options.face_mode', 'Режим круга'], ['options.use_atr', 'Использовать ATR'],
    ['options.search_rad', 'Радиус поиска'], ['options.verify_aim', 'Проверять наведение'],
    ['options.allow_single_face', 'Разрешить измерение одним кругом'],
    ['options.observation_name', 'Название наблюдения'],
    ['options.scheduled_by_cycles', 'Управление расписанием циклов'],
  ].map(([path, label]) => ({ path, label })),
  points: [
    ['numeric_id', 'Числовой идентификатор'], ['name', 'Название'], ['northing', 'Северная координата'],
    ['easting', 'Восточная координата'], ['height', 'Высота'], ['reflector_height_m', 'Высота отражателя, м'], ['targetHeight', 'Целевая высота, м'],
    ['lens_shift_mm', 'Смещение призмы, мм'], ['learn_only', 'Только ручное обучение'],
    ['scan_faces.face_i.status', 'Scan Face I · состояние'],
    ['scan_faces.face_i.scan_hz_rad', 'Scan Face I · Hz, рад'],
    ['scan_faces.face_i.scan_v_rad', 'Scan Face I · V, рад'],
    ['scan_faces.face_i.scanned_at', 'Scan Face I · время'],
    ['scan_faces.face_ii.status', 'Scan Face II · состояние'],
    ['scan_faces.face_ii.scan_hz_rad', 'Scan Face II · Hz, рад'],
    ['scan_faces.face_ii.scan_v_rad', 'Scan Face II · V, рад'],
    ['scan_faces.face_ii.scanned_at', 'Scan Face II · время'],
    ['learned_faces', 'Эталонные углы ручного Learn по кругам'],
  ].map(([path, label]) => ({ path, label })),
  setups: [
    ['name', 'Название'], ['northing', 'Северная координата'], ['easting', 'Восточная координата'],
    ['height', 'Высота'], ['zerodir_rad', 'Ориентирование, рад'], ['instrument_height_m', 'Высота инструмента, м'],
    ['save_raw_data', 'Сохранять исходные данные'], ['park_after_cycle', 'Парковать после цикла'], ['point_ids', 'Список точек'],
  ].map(([path, label]) => ({ path, label })),
  cycles: [
    ['name', 'Название'], ['interval_seconds', 'Интервал, сек.'], ['enabled', 'Цикл включён'],
    ['device_id', 'Устройство тахеометра'], ['point_ids', 'Список точек'], ['face_mode', 'Режим круга'],
    ['setup_id', 'Стояние'], ['cycle_type', 'Тип цикла'], ['sensor_ids', 'Список датчиков'],
    ['schedule.enabled', 'Расписание включено'], ['schedule.start_time', 'Время начала'],
    ['schedule.end_time', 'Время окончания'], ['schedule.start_date', 'Дата начала'],
    ['schedule.end_date', 'Дата окончания'],
  ].map(([path, label]) => ({ path, label })),
}
const schema_model_key = computed(() => props.section === 'points' ? 'point' : props.section === 'cycles' ? 'cycle' : props.section === 'setups' ? 'setup' : '')
const schema_properties = computed<Record<string, any>>(() => {
  const model_key = schema_model_key.value
  const model = model_key ? config_schema.value?.[model_key] : null
  return model?.properties && typeof model.properties === 'object' ? model.properties : {}
})
const field_options = computed(() => {
  const known = FIELD_OPTIONS[props.section].filter(field => (!field.path.startsWith('options.kolida_')
    || (selected.value && is_kolida_device(selected.value.value)))
    && (field.path !== 'options.auto_activate' || selected_driver_supports_auto_activate.value))
  const known_paths = new Set(known.map((field) => field.path))
  const dynamic = Object.entries(schema_properties.value)
    .filter(([path, schema]) => !known_paths.has(path) && schema?.editable !== false && !schema?.alias_of)
    .map(([path, schema]) => ({ path, label: String(schema?.description || path.replaceAll('_', ' ')) }))
  return [...known, ...dynamic]
})
const entry_select_options = computed(() => entries.value.map((entry) => ({ value: entry.id, label: `${entry.label} · ${entry.id}` })))
const field_labels = computed(() => new Map(field_options.value.map((field) => [field.path, field.label])))
const config_rows = computed<ConfigRow[]>(() => {
  if (!selected.value) return []
  const rows: ConfigRow[] = []
  const visit = (value: unknown, path: string) => {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        visit(child, path ? `${path}.${key}` : key)
      }
      return
    }
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
    const display = typeof value === 'string' ? value : JSON.stringify(redact_secrets(value))
    rows.push({ path, type: type === 'boolean' ? 'boolean' : type, value: display ?? '—' })
  }
  visit(redact_secrets(selected.value.value), '')
  return rows
})
const entries = computed<ConfigEntry[]>(() => {
  const value = raw.value
  if (Array.isArray(value)) {
    return value.filter((item): item is Record<string, unknown> =>
      typeof item === 'object' && item !== null && !Array.isArray(item))
      .filter((item) => {
        if (props.section !== 'devices' || !props.device_kind) return true
        const kind = String(item.kind ?? '').toLowerCase()
        const tps = ['tps', 'leica', 'total_station', 'kolida'].includes(kind)
        return props.device_kind === 'tps' ? tps : !tps
      })
      .map((item) => ({ id: String(item.id ?? ''), label: String(item.name ?? item.id ?? 'Элемент'), value: item }))
  }
  if (typeof value !== 'object' || value === null) return []
  const record = value as Record<string, unknown>
  if (props.section === 'setups') {
    return Object.entries(record).filter(([, item]) => typeof item === 'object' && item !== null && !Array.isArray(item))
      .map(([id, item]) => ({ id, label: String((item as Record<string, unknown>).name ?? id), value: item as Record<string, unknown> }))
  }
  return [{ id: '', label: props.title, value: record }]
})
const selected = computed(() => entries.value.find((entry) => entry.id === selected_id.value)
  ?? (props.section === 'devices' && props.device_kind === 'tps' ? null : entries.value[0] ?? null))
const is_collection = computed(() => ['devices', 'points', 'setups', 'cycles'].includes(props.section))
const can_create_entry = computed(() => ['devices', 'points', 'setups', 'cycles'].includes(props.section))
const available_create_drivers = computed(() => create_driver_catalog.value
  .filter((driver) => driver.device_kind === create_device_kind.value && driver.descriptor_available !== false)
  .slice().sort((left, right) => left.name.localeCompare(right.name, 'ru')))
const selected_create_driver = computed(() =>
  available_create_drivers.value.find((driver) => driver.key === create_driver.value) ?? null)
const patch_driver_kind = computed<'sensor' | 'tps'>(() => {
  const kind = String(selected.value?.value.kind ?? '').toLowerCase()
  return ['tps', 'leica', 'total_station', 'kolida'].includes(kind) ? 'tps' : 'sensor'
})
const available_patch_drivers = computed(() => create_driver_catalog.value
  .filter((driver) => driver.device_kind === patch_driver_kind.value && driver.descriptor_available !== false)
  .slice().sort((left, right) => left.name.localeCompare(right.name, 'ru')))
const selected_patch_driver = computed(() =>
  available_patch_drivers.value.find((driver) => driver.key === editor_text.value) ?? null)
const selected_tps_driver = computed(() => {
  const key = String(selected.value?.value.driver ?? '')
  return create_driver_catalog.value.find((item) => item.key === key) ?? null
})
const selected_tps_is_kolida = computed(() => !!selected.value && is_kolida_device(selected.value.value))
const selected_tps_capabilities = computed(() => {
  const driver = selected_tps_driver.value
  const caps = driver?.capabilities
  const kolida = selected_tps_is_kolida.value
  return {
    aiming: caps?.supports_aiming === true || driver?.supports_aiming === true || kolida,
    parking: caps?.supports_parking === true || driver?.supports_parking === true || kolida,
    autoActivation: caps?.supports_auto_activation === true || driver?.supports_auto_activation === true,
  }
})
const selected_driver_supports_auto_activate = computed(() => selected_tps_capabilities.value.autoActivation)
const tps_step_is_valid = computed(() => {
  const step = Number(tps_step.value)
  return Number.isFinite(step) && step >= 0.001 && step <= 5
})
const tps_target_is_valid = computed(() => {
  const hz = Number(tps_target_hz.value), v = Number(tps_target_v.value)
  const max_v = selected_tps_is_kolida.value ? 360 : 180
  return Number.isFinite(hz) && Number.isFinite(v) && hz >= 0 && hz < 360 && v >= 0 && v < max_v
})

async function set_tps_auto_activation(enabled: boolean): Promise<void> {
  if (!selected.value || !selected_tps_capabilities.value.autoActivation || saving.value) return
  saving.value = true
  error.value = ''
  message.value = ''
  try {
    await patch_station_config(station_connection.value, 'devices', { options: { auto_activate: enabled } }, selected.value.id)
    await load()
    message.value = enabled ? 'Автоматическая активация GeoCOM включена.' : 'Автоматическая активация GeoCOM отключена.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось изменить автоматическую активацию GeoCOM.'
  } finally { saving.value = false }
}

async function run_absolute_tps_position(): Promise<void> {
  const device = selected.value
  if (!device || !device.value.enabled || !station_connected.value || tps_busy.value || !tps_target_is_valid.value) return
  tps_busy.value = true
  tps_error.value = ''
  tps_message.value = ''
  try {
    const response = await position_station_telescope(station_connection.value, device.id,
      Number(tps_target_hz.value), Number(tps_target_v.value))
    if (response?.ok !== true || response.result?.verified !== true) {
      throw new Error('Field_Node не подтвердил достижение заданных углов.')
    }
    const angles = response.result.after_rad
    if (Array.isArray(angles) && angles.length >= 2 && angles.every(value => typeof value === 'number')) {
      tps_last_angles.value = [Number(angles[0]), Number(angles[1])]
    }
    tps_message.value = `Поворот на Hz ${Number(tps_target_hz.value)}° / V ${Number(tps_target_v.value)}° подтверждён.`
  } catch (cause) {
    tps_error.value = cause instanceof Error ? cause.message : 'Не удалось повернуть тахеометр на заданные углы.'
  } finally {
    tps_busy.value = false
    await refresh_tps_pending_state()
  }
}

async function refresh_tps_face(): Promise<void> {
  const device = selected.value
  if (!device || !device.value.enabled || !station_connected.value || tps_busy.value) return
  tps_busy.value = true
  tps_error.value = ''
  try {
    const response = await read_station_telescope_face(station_connection.value, device.id)
    if (!response?.ok || !response.result?.face) throw new Error('Field_Node не смог определить текущую сторону трубы.')
    tps_current_face.value = response.result.face
    tps_face_angles.value = response.result.angles_rad ?? null
  } catch (cause) {
    tps_current_face.value = null
    tps_error.value = cause instanceof Error ? cause.message : 'Не удалось прочитать Face тахеометра.'
  } finally { tps_busy.value = false }
}

async function change_tps_face(face: 'face_i' | 'face_ii'): Promise<void> {
  const device = selected.value
  if (!device || !device.value.enabled || !station_connected.value || tps_busy.value) return
  if (!window.confirm(`Переключить тахеометр на Face ${face === 'face_i' ? 'I' : 'II'}?`)) return
  tps_busy.value = true
  tps_error.value = ''
  tps_message.value = ''
  try {
    const response = await set_station_telescope_face(station_connection.value, device.id, face)
    if (!response?.ok || response.result?.face !== face) throw new Error('Field_Node не подтвердил переключение Face.')
    tps_current_face.value = response.result.face
    tps_face_angles.value = response.result.angles_rad ?? null
    tps_message.value = `Тахеометр переключён на Face ${face === 'face_i' ? 'I' : 'II'}.`
  } catch (cause) {
    tps_current_face.value = null
    tps_error.value = cause instanceof Error ? cause.message : 'Не удалось переключить Face.'
  } finally { tps_busy.value = false }
}

async function refresh_tps_pending_state(): Promise<void> {
  const device = selected.value
  if (!device || !device.value.enabled || !station_connected.value) {
    tps_pending_command.value = false
    return
  }
  try {
    const response = await read_station_status(station_connection.value)
    const sessions = response.leica_sessions
    const session = typeof sessions === 'object' && sessions !== null
      ? (sessions as Record<string, unknown>)[device.id] : null
    if (typeof session === 'object' && session !== null) {
      const state = session as Record<string, unknown>
      tps_pending_command.value = state.reset_available === true
        || state.motion_stop_required === true || Boolean(state.kolida_pending)
    } else tps_pending_command.value = false
  } catch {
    // Fail closed: without station status, the UI must not imply the device is idle.
    tps_pending_command.value = true
  }
}

function open_tps_remote(): void {
  tps_remote_open.value = true
  tps_current_face.value = null
  void Promise.all([refresh_tps_face(), refresh_tps_pending_state()])
}

async function reset_tps_pending(): Promise<void> {
  const device = selected.value
  if (!device || !device.value.enabled || !station_connected.value || tps_busy.value || saving.value) return
  if (!window.confirm('Остановить движение, проверить состояние тахеометра и отменить последнюю незавершённую команду?')) return
  tps_busy.value = true
  tps_error.value = ''
  tps_message.value = ''
  let reset_succeeded = false
  try {
    const response = await reset_station_telescope_pending(station_connection.value, device.id)
    if (!response?.ok || response.result?.ok !== true || response.result?.reset !== true) {
      throw new Error(response?.result?.reason === 'no_pending_command'
        ? 'У тахеометра нет незавершённой команды.'
        : 'Field_Node не подтвердил безопасный сброс последней команды.')
    }
    tps_pending_command.value = false
    reset_succeeded = true
    tps_message.value = response.result.message || 'Последняя команда отменена после подтверждённой остановки.'
  } catch (cause) {
    tps_error.value = cause instanceof Error ? cause.message : 'Не удалось сбросить последнюю команду.'
  } finally {
    tps_busy.value = false
    if (reset_succeeded) await refresh_tps_face()
    await refresh_tps_pending_state()
  }
}

async function run_tps_control(operation: 'left' | 'right' | 'up' | 'down' | 'park'): Promise<void> {
  const device = selected.value
  if (!device || !device.value.enabled || !station_connected.value || tps_busy.value || saving.value) return
  const aiming = operation !== 'park'
  if (aiming && !selected_tps_capabilities.value.aiming) {
    tps_error.value = 'Драйвер не объявляет поддержку позиционирования.'
    return
  }
  if (operation === 'park' && !selected_tps_capabilities.value.parking) {
    tps_error.value = 'Драйвер не объявляет поддержку парковки.'
    return
  }
  const step = Number(tps_step.value)
  if (aiming && (!Number.isFinite(step) || step < 0.001 || step > 5)) {
    tps_error.value = 'Шаг должен быть в диапазоне от 0,001° до 5°.'
    return
  }
  if (operation === 'park' && !window.confirm('Повернуть тахеометр в парковочное положение Hz=0°, V=180° (вниз)?')) return
  tps_busy.value = true
  tps_error.value = ''
  tps_message.value = ''
  try {
    const response = operation === 'park'
      ? await park_station_telescope(station_connection.value, device.id)
      : await aim_station_telescope(station_connection.value, device.id,
        operation === 'left' ? -step : operation === 'right' ? step : 0,
        operation === 'up' ? -step : operation === 'down' ? step : 0)
    const payload = response as { ok?: boolean; result?: { ok?: boolean; verified?: boolean; after_rad?: number[]; parked_downward?: boolean } } | null
    if (!payload || payload.ok !== true || payload.result?.ok !== true) throw new Error('Field_Node не подтвердил выполнение команды.')
    if (operation === 'park' && payload.result.parked_downward !== true) throw new Error('Field_Node не подтвердил парковку.')
    if (aiming && payload.result.verified !== true) throw new Error('Прибор не подтвердил достижение целевого угла.')
    if (Array.isArray(payload.result.after_rad)) tps_last_angles.value = payload.result.after_rad
    tps_message.value = operation === 'park' ? 'Парковка вниз (Hz=0°, V=180°) подтверждена Field_Node.' : `Позиционирование на шаг ${step}° выполнено и проверено.`
  } catch (cause) {
    tps_error.value = cause instanceof Error ? cause.message : 'Команда тахеометру не выполнена.'
  } finally {
    tps_busy.value = false
    await refresh_tps_pending_state()
  }
}
watch(create_device_kind, () => { create_driver.value = '' })


const is_secret_field = (field: string): boolean => /token|password|secret|credential|private_key/i.test(field)
function redact_secrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact_secrets)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) =>
    [key, is_secret_field(key) && child ? '••••••••' : redact_secrets(child)]))
}
function read_path(record: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((current, part) => {
    if (typeof current !== 'object' || current === null || Array.isArray(current)) return undefined
    return (current as Record<string, unknown>)[part]
  }, record)
}
const selected_field_value = computed(() => selected.value && field_path.value
  ? read_path(selected.value.value, field_path.value) : undefined)
const selected_field_schema = computed(() => {
  const parts = field_path.value.split('.')
  let value: any = schema_properties.value
  for (const part of parts) value = value?.[part]?.properties ?? value?.[part]
  return value && typeof value === 'object' ? value : null
})
const schema_type = computed(() => {
  const type = selected_field_schema.value?.type
  return Array.isArray(type) ? type.find((item: string) => item !== 'null') : type
})
const field_is_array = computed(() => ['point_ids', 'sensor_ids'].includes(field_path.value)
  || schema_type.value === 'array'
  || (Array.isArray(selected_field_value.value)
    && selected_field_value.value.every((item) => typeof item === 'string')))
const field_is_boolean = computed(() => ['park_after_cycle', 'options.auto_activate'].includes(field_path.value)
  || typeof selected_field_value.value === 'boolean' || schema_type.value === 'boolean')
const field_is_number = computed(() => typeof selected_field_value.value === 'number' || ['number', 'integer'].includes(schema_type.value))
const field_is_secret = computed(() => is_secret_field(field_path.value.split('.').at(-1) ?? ''))
const enum_options: Record<string, { value: string; label: string }[]> = {
  face_mode: [
    { value: 'per_point_two_face', label: 'Два круга для каждой точки' },
    { value: 'face_i', label: 'Круг I' },
    { value: 'face_ii', label: 'Круг II' },
  ],
  'options.protocol_profile': ['auto', 'leica', 'kolida_kts491r', 'kolida_kts591'].map(value => ({ value, label: value })),
  'options.face_mode': [
    { value: 'per_point_two_face', label: 'Два круга для каждой точки' },
    { value: 'face_i', label: 'Круг I' },
    { value: 'face_ii', label: 'Круг II' },
  ],
  cycle_type: [{ value: 'leica', label: 'Тахеометр' }, { value: 'sensors', label: 'Датчики' }],
}
const field_enum_options = computed(() => {
  if (props.section === 'devices' && field_path.value === 'driver') {
    const options = available_patch_drivers.value.map((driver) => ({
      value: driver.key,
      label: `${driver.name} · ${driver.key}`,
    }))
    const current = typeof selected_field_value.value === 'string' ? selected_field_value.value : ''
    if (current && !options.some((option) => option.value === current)) {
      options.unshift({ value: current, label: `${current} · отсутствует в реестре` })
    }
    return options
  }
  return enum_options[field_path.value] ?? []
})
const field_enum_select_options = computed(() => field_enum_options.value.map((option) => ({ value: option.value, label: option.label })))
function choose_field(path: string): void {
  field_path.value = path
  update_value()
}
function update_value(): void {
  if (!selected.value || !field_path.value.trim()) { patch_json.value = 'null'; return }
  const path = field_path.value.trim()
  const value = read_path(selected.value.value, path)
  patch_json.value = is_secret_field(path.split('.').at(-1) ?? '')
    ? '' : value === undefined ? 'null' : JSON.stringify(value, null, 2)
  editor_text.value = typeof value === 'string' && !is_secret_field(path.split('.').at(-1) ?? '') ? value : ''
  editor_number.value = typeof value === 'number' ? String(value) : ''
  editor_boolean.value = value === true
  editor_array.value = Array.isArray(value) ? value.map((item) => String(item)) : []
}
function choose_entry(): void { pending_patch.value = {}; update_value() }

async function open_create_entry(): Promise<void> {
  const id = `${props.section === 'devices' ? (props.device_kind === 'sensor' ? 'sensor' : 'tps') : props.section === 'cycles' ? 'cycle' : props.section === 'points' ? 'point' : 'setup'}-${Date.now().toString(36)}`
  create_id.value = id
  create_name.value = props.section === 'devices' ? (props.device_kind === 'sensor' ? 'Новый датчик' : 'Новый тахеометр') : props.section === 'cycles' ? 'Новый цикл' : props.section === 'points' ? 'Новая точка' : 'Новое стояние'
  create_device_kind.value = props.device_kind === 'sensor' ? 'sensor' : 'tps'
  create_driver.value = ''
  error.value = ''
  message.value = ''
  if (props.section === 'devices') {
    await load_driver_catalog()
  }
  create_connection_type.value = 'serial'
  create_point_ids.value = []
  create_sensor_ids.value = []
  create_enabled.value = false
  create_face_mode.value = 'per_point_two_face'
  create_point_learn_only.value = true
  create_point_northing.value = ''
  create_point_easting.value = ''
  create_point_height.value = ''
  create_point_target_height.value = '0'
  create_point_reflector_height.value = '0'
  create_point_lens_shift.value = '0'
  create_auto_activate.value = false
  create_interval.value = '600'
  if (props.section === 'cycles') {
    const [device_data, point_data] = await Promise.all([
      read_station_config_section(station_connection.value, 'devices'),
      read_station_config_section(station_connection.value, 'points'),
    ])
    const points = Array.isArray(point_data) ? point_data as Record<string, unknown>[] : []
    const devices = Array.isArray(device_data) ? device_data as Record<string, unknown>[] : []
    const tps = devices.find((item) => ['tps', 'leica', 'total_station'].includes(String(item.kind ?? '').toLowerCase()))
    const sensors = devices.filter((item) => !['tps', 'leica', 'total_station'].includes(String(item.kind ?? '').toLowerCase()))
    const cycle_type = tps ? 'leica' : 'sensors'
    create_devices.value = devices
    create_points.value = points
    create_cycle_type.value = cycle_type
    create_device_id.value = tps ? String(tps.id ?? '') : ''
    create_point_ids.value = tps && points[0]?.id ? [String(points[0].id)] : []
    create_sensor_ids.value = !tps && sensors[0]?.id ? [String(sensors[0].id)] : []

  } else if (props.section === 'points') {

  } else {
    create_northing.value = '0'; create_easting.value = '0'; create_height.value = '0'

  }
  creating.value = true
}

async function load_driver_catalog(): Promise<void> {
  if (create_drivers_loading.value) return
  create_drivers_loading.value = true
  driver_catalog_error.value = ''
  try {
    create_driver_catalog.value = await read_station_device_drivers(station_connection.value)
  } catch (cause) {
    create_driver_catalog.value = []
    driver_catalog_error.value = cause instanceof Error
      ? cause.message : 'Не удалось загрузить каталог драйверов Field_Node.'
  } finally {
    create_drivers_loading.value = false
  }
}

async function create_entry(): Promise<void> {
  if (!can_create_entry.value || saving.value) return
  let entry: Record<string, unknown>
  try {
    if (props.section === 'devices') {
      const baud = Number(create_baud.value), address = Number(create_bus_address.value), port = Number(create_port.value)
      if (!selected_create_driver.value) throw new Error('Выберите драйвер из каталога Field_Node.')
      if (create_connection_type.value === 'serial' && (!Number.isInteger(baud) || baud < 300)) throw new Error('Проверьте скорость последовательного порта.')
      if (create_connection_type.value === 'tcp' && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error('Проверьте TCP-порт.')
      if (is_creating_kolida.value && (create_connection_type.value !== 'serial'
        || !create_serial_port.value.trim() || !/^[0-9]+$/.test(kolida_serial.value))) {
        throw new Error('Для KTS-591 укажите последовательный порт и серийный номер из цифр.')
      }
      const selected_driver_key = selected_create_driver.value.key.toLowerCase()
      const device_kind = create_device_kind.value === 'sensor' ? 'sensor' : selected_driver_key === 'geocom' ? 'leica' : 'tps'
      entry = { id: create_id.value.trim(), kind: device_kind, name: create_name.value.trim(), enabled: false, driver: selected_create_driver.value.key,
        connection: create_connection_type.value === 'tcp' ? { type: 'tcp', host: create_host.value.trim(), port } : { type: 'serial', serial_port: create_serial_port.value.trim(), baud, bus_address: address },
        options: {
          ...(is_creating_kolida.value ? { protocol_profile: 'kolida_kts591', kolida_serial: kolida_serial.value, initialize: false, face_mode: 'face_i' } : {}),
          auto_activate: selected_create_driver.value.supports_auto_activation === true && create_auto_activate.value,
        } }
    } else if (props.section === 'cycles') {
      const interval = Number(create_interval.value)
      if (!Number.isInteger(interval) || interval < 1) throw new Error('Интервал цикла должен быть целым числом больше нуля.')
      if (create_cycle_type.value === 'leica' && (!create_device_id.value || !create_point_ids.value.length))
        throw new Error('Для цикла тахеометра выберите устройство и хотя бы одну точку.')
      if (create_cycle_type.value === 'sensors' && !create_sensor_ids.value.length)
        throw new Error('Для цикла датчиков выберите хотя бы один датчик.')
      entry = { id: create_id.value.trim(), name: create_name.value.trim(), cycle_type: create_cycle_type.value,
        enabled: create_enabled.value, interval_seconds: interval,
        device_id: create_cycle_type.value === 'leica' ? create_device_id.value : '',
        point_ids: create_cycle_type.value === 'leica' ? create_point_ids.value : [],
        sensor_ids: create_cycle_type.value === 'sensors' ? create_sensor_ids.value : [],
        face_mode: create_face_mode.value,
        setup_id: is_kolida_cycle.value ? create_device_id.value : '', schedule: { enabled: false } }
    } else if (props.section === 'points') {
      const target_height = Number(create_point_target_height.value)
      const reflector_height = Number(create_point_reflector_height.value)
      const lens_shift = Number(create_point_lens_shift.value)
      if (![target_height, reflector_height, lens_shift].every(Number.isFinite)) {
        throw new Error('Target height, высота отражателя и смещение линзы должны быть корректными числами.')
      }
      const point_entry: Record<string, unknown> = {
        id: create_id.value.trim(),
        numeric_id: Math.max(0, ...entries.value.map((item) => Number(item.value.numeric_id) || 0)) + 1,
        name: create_name.value.trim(),
        learn_only: create_point_learn_only.value,
        targetHeight: target_height,
        reflector_height_m: reflector_height,
        lens_shift_mm: lens_shift,
      }
      if (!create_point_learn_only.value) {
        const northing_text = create_point_northing.value.trim()
        const easting_text = create_point_easting.value.trim()
        const height_text = create_point_height.value.trim()
        const northing = Number(northing_text), easting = Number(easting_text), height = Number(height_text)
        if (!northing_text || !easting_text || !height_text || ![northing, easting, height].every(Number.isFinite)) {
          throw new Error('Для точки без Learned_only необходимо указать корректные Northing, Easting и Height.')
        }
        Object.assign(point_entry, { northing, easting, height })
      }
      entry = point_entry
    } else {
      const northing = Number(create_northing.value), easting = Number(create_easting.value), height = Number(create_height.value)
      if (![northing, easting, height].every(Number.isFinite)) throw new Error('Координаты должны быть числами.')
      entry = { id: create_id.value.trim(), name: create_name.value.trim(), northing, easting, height,
        zerodir_rad: 0, instrument_height_m: 0, save_raw_data: true, park_after_cycle: false, point_ids: [] }
    }
    if (!String(entry.id ?? '').trim()) throw new Error('Укажите уникальный идентификатор записи.')
    if (!String(entry.name ?? '').trim()) throw new Error('Укажите название записи.')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Проверьте параметры новой записи.'
    return
  }
  saving.value = true
  error.value = ''
  message.value = ''
  try {
    if (props.section === 'cycles') await validate_cycle_device(entry)
    const result = props.section === 'devices'
      ? await create_station_device_config(station_connection.value, entry)
      : await create_station_config_entry(station_connection.value, props.section as 'cycles' | 'points' | 'setups', entry)
    output_result.value = redact_secrets(result)
    publish_station_output(`POST config/${props.section}`, output_result.value)
    const new_id = String(entry.id)
    creating.value = false
    await load()
    selected_id.value = new_id
    message.value = 'Новая запись создана и сохранена на станции.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось создать запись.'
  } finally { saving.value = false }
}

async function delete_entry(): Promise<void> {
  if (!selected.value || !selected.value.id || saving.value) return
  if (!['devices', 'points', 'cycles', 'setups'].includes(props.section)) return
  const section = props.section as 'devices' | 'points' | 'cycles' | 'setups'
  const id = selected.value.id
  if (section === 'devices') {
    saving.value = true; error.value = ''; delete_impact.value = []
    try {
      const preview = await read_station_config_references(station_connection.value, 'devices', id)
      delete_impact.value = [
        ...(preview.references || []).map((item) => `${item.type === 'cycle' ? 'Цикл' : 'Setup'}: ${item.name || item.id}`),
        ...(preview.cycles_to_remove || []).map((cycle_id) => `Будет удалён пустой цикл: ${cycle_id}`),
      ]
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Не удалось проверить связанные конфигурации.'
      return
    } finally { saving.value = false }
    delete_target.value = { section, id }
    delete_setup_choice.value = false
    delete_dialog_open.value = true
    return
  }
  await execute_delete(section, id, false)
}

async function execute_delete(section: 'devices' | 'points' | 'cycles' | 'setups', id: string, delete_setup: boolean): Promise<void> {
  let impact = ''
  try {
    if (section === 'devices') {
      saving.value = true; error.value = ''; message.value = ''
      try {
        const result = await delete_station_config_entry(station_connection.value, section, id, { delete_setup })
        output_result.value = redact_secrets(result)
        message.value = `Устройство ${id} удалено${delete_setup ? ' вместе с Setup' : '; Setup сохранён'}.`
        delete_dialog_open.value = false
        delete_target.value = null
        await load()
      } catch (cause) {
        error.value = cause instanceof Error ? cause.message : 'Не удалось удалить устройство.'
      } finally {
        saving.value = false
      }
      return
    } else if (section === 'points') {
      const [cycles_raw, setups_raw] = await Promise.all([
        read_station_config_section(station_connection.value, 'cycles'),
        read_station_config_section(station_connection.value, 'setups'),
      ])
      const cycles = Array.isArray(cycles_raw) ? cycles_raw as Record<string, unknown>[] : []
      const setups = setups_raw && typeof setups_raw === 'object' ? setups_raw as Record<string, Record<string, unknown>> : {}
      const affected_cycles = cycles.filter((cycle) => Array.isArray(cycle.point_ids) && cycle.point_ids.map(String).includes(id))
      const affected_setups = Object.entries(setups).filter(([, setup]) => Array.isArray(setup.point_ids) && setup.point_ids.map(String).includes(id))
      if (affected_cycles.length || affected_setups.length) {
        impact = `

Связанные объекты:
Циклы: ${affected_cycles.map((item) => String(item.name ?? item.id)).join(', ') || 'нет'}
Setup: ${affected_setups.map(([key]) => key).join(', ') || 'нет'}
Циклы, в которых не останется точек, будут удалены.`
      }
    } else if (section === 'setups') {
      const cycles_raw = await read_station_config_section(station_connection.value, 'cycles')
      const cycles = Array.isArray(cycles_raw) ? cycles_raw as Record<string, unknown>[] : []
      const affected = cycles.filter((cycle) => String(cycle.setup_id ?? '') === id)
      if (affected.length) impact = `

Ссылки на Setup будут очищены в циклах: ${affected.map((item) => String(item.name ?? item.id)).join(', ')}.`
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось проверить связанные конфигурации.'
    return
  }
  if (!window.confirm(`Удалить ${section}: ${selected.value?.label ?? id} (${id})?${impact}

Операция изменит конфигурацию станции.`)) return
  saving.value = true; error.value = ''; message.value = ''
  try {
    const result = await delete_station_config_entry(station_connection.value, section, id)
    output_result.value = redact_secrets(result)
    publish_station_output(`DELETE config/${section}/${id}`, output_result.value)
    await load()
    message.value = 'Запись удалена. Связанные конфигурации обновлены.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось удалить запись.'
  } finally { saving.value = false }
}

async function reset_section(section: 'points' | 'cycles' | 'setups' | 'all'): Promise<void> {
  if (saving.value) return
  const label = section === 'all' ? 'Points, Cycles и Setups' : section
  const detail = section === 'all'
    ? 'Все три раздела будут заменены независимыми пустыми шаблонами.'
    : `Раздел ${section} будет восстановлен из шаблона. Связанные ссылки будут очищены, а несовместимые циклы удалены.`
  if (!window.confirm(`Выполнить сброс ${label}?

${detail}

Существующие пользовательские настройки будут потеряны.`)) return
  saving.value = true; error.value = ''; message.value = ''
  try {
    const result = await reset_station_config(station_connection.value, section)
    output_result.value = redact_secrets(result)
    publish_station_output(`POST config/reset/${section}`, output_result.value)
    await load()
    message.value = `Сброс ${label} выполнен. Конфигурация повторно загружена.`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось выполнить сброс конфигурации.'
  } finally { saving.value = false }
}

async function load(): Promise<void> {
  if (!station_connected.value) return
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    const [section_value, schema_value] = await Promise.all([
      read_station_config_section(station_connection.value, props.section),
      read_station_config_schema(station_connection.value).catch(() => null),
    ])
    raw.value = section_value
    config_schema.value = schema_value
    if (props.section === 'devices') await load_driver_catalog()
    else {
      create_driver_catalog.value = []
      driver_catalog_error.value = ''
    }
    const previous_id = selected_id.value
    if (props.section === 'devices' && props.device_kind === 'tps') {
      selected_id.value = choose_default_tps_device(
        entries.value.map((entry) => entry.value as import('@/api/station_client').StationDevice),
        previous_id,
      )
    } else {
      selected_id.value = entries.value.some((entry) => entry.id === previous_id)
        ? previous_id : (entries.value[0]?.id ?? '')
    }
    field_path.value = ''
    patch_json.value = 'null'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось загрузить конфигурацию.'
  } finally { loading.value = false }
}

function make_patch(path: string, value: unknown): Record<string, unknown> {
  if (path === 'options.kolida_serial' && (typeof value !== 'string' || !/^[0-9]+$/.test(value))) {
    throw new Error('Серийный номер Kolida должен состоять из цифр.')
  }
  const parts = path.split('.').map((part) => part.trim())
  if (!parts.length || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) {
    throw new Error('Укажите корректный путь поля, например options.initialize.')
  }
  const patch: Record<string, unknown> = {}
  let target = patch
  for (const part of parts.slice(0, -1)) {
    target[part] = {}
    target = target[part] as Record<string, unknown>
  }
  target[parts[parts.length - 1]!] = value
  return patch
}

function stage_current_field(): void {
  if (!selected.value || !field_path.value.trim()) return
  let value: unknown
  if (field_is_boolean.value) value = editor_boolean.value
  else if (field_is_number.value) {
    const text = String(editor_number.value ?? '').trim(); value = Number(text)
    if (!text || !Number.isFinite(value)) { error.value = 'Введите корректное число.'; return }
  } else if (field_is_array.value) value = editor_array.value.map(item => item.trim()).filter(Boolean)
  else if (field_enum_options.value.length || typeof selected_field_value.value === 'string' || selected_field_value.value === undefined) value = editor_text.value
  else { try { value = JSON.parse(patch_json.value) } catch { error.value = 'Некорректный JSON.'; return } }
  try {
    const staged = make_patch(field_path.value, value)
    if (props.section === 'devices' && field_path.value === 'driver') {
      const driver = create_driver_catalog.value.find((item) => item.key === String(value))
      if (driver?.device_kind === 'tps') staged.kind = String(value).toLowerCase() === 'geocom' ? 'leica' : 'tps'
    }
    const merge = (target: Record<string, any>, source: Record<string, any>) => {
      for (const [key, child] of Object.entries(source)) {
        if (child && typeof child === 'object' && !Array.isArray(child)) {
          const base = target[key] && typeof target[key] === 'object' && !Array.isArray(target[key]) ? target[key] : {}
          target[key] = { ...base }; merge(target[key], child)
        } else target[key] = child
      }
    }
    const next = { ...pending_patch.value }; merge(next, staged); pending_patch.value = next
    message.value = `Поле ${field_path.value} добавлено в пакет изменений (${Object.keys(next).length} верхнеуровневых групп).`
    error.value = ''
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'Не удалось добавить поле.' }
}
async function validate_cycle_device(cycle: Record<string, unknown>): Promise<void> {
  if (cycle.cycle_type === 'sensors' || !cycle.device_id) return
  const devices = await read_station_devices(station_connection.value)
  const device = devices.find(item => item.id === cycle.device_id)
  if (!device || !is_kolida_device(device) || cycle.enabled === false) return
  const [points, setups] = await Promise.all([
    read_station_points(station_connection.value), read_station_setups(station_connection.value),
  ])
  const issue = get_kolida_cycle_error(device, cycle, points, setups)
  if (issue) throw new Error(issue)
}

async function apply_pending_patch(): Promise<void> {
  if (!selected.value || !Object.keys(pending_patch.value).length || saving.value) return
  if (props.section === 'points' && pending_patch.value.learn_only === false) {
    const current = selected.value.value
    for (const [key, label] of [['northing','Northing'],['easting','Easting'],['height','Height']] as const) {
      if ((current as any)[key] === '' || (current as any)[key] == null) {
        const entered = window.prompt(`Введите ${label} для точки ${selected.value.id}:`)
        if (entered === null || !entered.trim() || !Number.isFinite(Number(entered))) { error.value = `Требуется корректное значение ${label}.`; return }
        pending_patch.value = { ...pending_patch.value, [key]: Number(entered) }
      }
    }
  }
  saving.value = true; error.value = ''; message.value = ''
  try {
    if (props.section === 'cycles' && pending_patch.value.enabled !== false) {
      await validate_cycle_device({ ...selected.value.value, ...pending_patch.value })
    }
    const result = await patch_station_config(station_connection.value, props.section, pending_patch.value, is_collection.value ? selected.value.id : undefined)
    if (result !== undefined) { const safe = redact_secrets(result); output_result.value = safe; publish_station_output(`PATCH ${props.section}/${selected.value.id}`, safe) }
    pending_patch.value = {}; await load(); message.value = 'Пакет изменений сохранён станцией.'
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'Не удалось сохранить пакет изменений.' }
  finally { saving.value = false }
}

async function save(): Promise<void> {
  if (!selected.value || !field_path.value.trim() || saving.value) return
  if (!patch_json.value.trim()) {
    error.value = 'Для секретного поля введите новое значение явно.'
    return
  }
  let value: unknown
  if (field_is_secret.value && !editor_text.value.trim()) {
    error.value = 'Для секретного поля введите новое значение явно.'
    return
  }
  if (field_is_boolean.value) value = editor_boolean.value
  else if (field_is_number.value) {
    const numeric_text = String(editor_number.value ?? '').trim()
    value = Number(numeric_text)
    if (!numeric_text || !Number.isFinite(value)) {
      error.value = 'Введите корректное число.'
      return
    }
  } else if (field_is_array.value) {
    value = editor_array.value.map((item) => item.trim()).filter(Boolean)
  } else if (field_enum_options.value.length) value = editor_text.value
  else if (typeof selected_field_value.value === 'string' || selected_field_value.value === undefined) value = editor_text.value
  else {
    try { value = JSON.parse(patch_json.value) } catch {
      error.value = 'Для этого сложного поля требуется корректный JSON.'
      return
    }
  }
  let patch: Record<string, unknown>
  try { patch = make_patch(field_path.value, value) } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Некорректный путь поля.'
    return
  }
  if (props.section === 'devices' && field_path.value === 'driver') {
    const selected_driver = create_driver_catalog.value.find((driver) => driver.key === String(value))
    if (selected_driver?.device_kind === 'tps') {
      patch.kind = String(value).toLowerCase() === 'geocom' ? 'leica' : 'tps'
    }
  }
  // A point cannot become a fixed point without known coordinates. Offer to
  // collect all three values before sending the single atomic PATCH.
  if (props.section === 'points' && field_path.value === 'learn_only' && value === false) {
    const current = selected.value?.value ?? {}
    const coordPatch: Record<string, unknown> = {}
    for (const [key, label] of [['northing', 'Northing'], ['easting', 'Easting'], ['height', 'Height']] as const) {
      const existing = (current as Record<string, unknown>)[key]
      if (existing === null || existing === undefined || existing === '') {
        const entered = window.prompt(`Введите ${label} для точки ${selected.value?.id ?? ''}:`)
        if (entered === null || !entered.trim() || !Number.isFinite(Number(entered))) {
          error.value = `Для отключения learn_only необходимо указать корректное значение ${label}.`
          return
        }
        coordPatch[key] = Number(entered)
      }
    }
    patch = { ...patch, ...coordPatch }
  }
  if (is_collection.value && !selected.value.id) {
    error.value = 'У выбранной записи отсутствует идентификатор.'
    return
  }
  saving.value = true
  error.value = ''
  message.value = ''
  try {
    if (props.section === 'cycles' && patch.enabled !== false) {
      await validate_cycle_device({ ...selected.value.value, ...patch })
    }
    const result = await patch_station_config(
      station_connection.value, props.section, patch,
      is_collection.value ? selected.value.id : undefined,
    )
    if (result !== undefined) {
      const safe_result = redact_secrets(result)
      output_result.value = safe_result
      publish_station_output(`PATCH ${props.section}${selected.value.id ? `/${selected.value.id}` : ''}`, safe_result)
    }
    await load()
    message.value = 'Изменение сохранено станцией.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось сохранить конфигурацию.'
  } finally { saving.value = false }
}
const output_result = ref<unknown>(null)

watch(() => [props.section, props.device_kind], () => { output_result.value = null; void load() })
watch(() => route.fullPath, () => { output_result.value = null })
watch(selected, () => { if (field_path.value) update_value() })
onMounted(load)
</script>

<template>
  <section>
    <PageHeader :title="title">
      <template #actions>
        <button class="btn" :disabled="loading || !station_connected" @click="load">{{ loading ? 'Загрузка…' : 'Обновить' }}</button>
      </template>
    </PageHeader>
    <p v-if="!station_connected" class="notice">Подключитесь к станции во вкладке «Узел».</p>
    <template v-else>
      <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
      <p v-else-if="message" class="notice">{{ message }}</p>
      <p v-if="loading" class="muted">Загрузка конфигурации…</p>
      <section v-if="!loading && section === 'devices' && device_kind === 'tps' && selected" class="panel tps-config-controls">
        <div class="tps-config-heading">
          <div><h2>Управление тахеометром</h2><p class="muted">{{ selected.label }} · {{ selected.id }}</p></div>
          <button class="btn btn-primary" type="button" :disabled="selected.value.enabled !== true" @click="open_tps_remote">Ручное управление</button>
        </div>
        <div class="tps-config-actions">
          <button v-if="selected_tps_capabilities.parking" class="btn btn-danger" type="button"
            :disabled="selected.value.enabled !== true || tps_busy || saving" @click="run_tps_control('park')">Парковка</button>
          <label v-if="selected_tps_capabilities.autoActivation" class="boolean-editor">
            <input type="checkbox" :checked="read_path(selected.value, 'options.auto_activate') === true"
              :disabled="saving || selected.value.enabled !== true"
              @change="set_tps_auto_activation(($event.target as HTMLInputElement).checked)" />
            Автоматическая активация GeoCOM
          </label>
          <span v-else-if="selected_tps_is_kolida" class="muted">Для Kolida KTS-591 автоматическая активация GeoCOM не требуется.</span>
        </div>
        <p v-if="tps_message" class="notice" role="status">{{ tps_message }}</p>
        <p v-if="tps_error" class="notice notice-error" role="alert">{{ tps_error }}</p>
      </section>
      <Teleport to="body">
        <div v-if="tps_remote_open" class="tps-modal-backdrop" role="presentation" @click.self="tps_remote_open = false" @keydown.esc="tps_remote_open = false">
          <section class="panel tps-remote-modal" role="dialog" aria-modal="true" aria-label="Ручное управление тахеометром">
            <header class="tps-modal-header"><div><h2>Пульт ручного управления</h2><p class="muted">{{ selected?.label }} · {{ selected?.id }} · {{ selected?.value.driver }}</p></div><button class="btn" type="button" aria-label="Закрыть пульт" @click="tps_remote_open = false">✕</button></header>
            <section class="tps-face-control" aria-label="Сторона трубы">
              <div><strong>Текущий Face:</strong> <span :class="tps_current_face ? 'tps-face-known' : 'tps-face-unknown'">{{ tps_current_face === 'face_i' ? 'Face I' : tps_current_face === 'face_ii' ? 'Face II' : 'не определён' }}</span></div>
              <div class="tps-face-actions">
                <button class="btn" type="button" :disabled="tps_busy" @click="refresh_tps_face">Обновить Face</button>
                <button class="btn" type="button" :class="{ 'btn-primary': tps_current_face === 'face_i' }" :disabled="tps_busy || tps_current_face === 'face_i'" @click="change_tps_face('face_i')">Face I</button>
                <button class="btn" type="button" :class="{ 'btn-primary': tps_current_face === 'face_ii' }" :disabled="tps_busy || tps_current_face === 'face_ii'" @click="change_tps_face('face_ii')">Face II</button>
              </div>
            </section>
            <div class="tps-face-actions">
              <button class="btn btn-danger" type="button" :disabled="!tps_pending_command || tps_busy || saving"
                @click="reset_tps_pending">Сбросить последнюю команду</button>
              <small v-if="tps_pending_command" role="status">Станция сообщает о незавершённой команде. Сначала остановите и сбросьте её.</small>
            </div>
            <label class="tps-step-field">Шаг поворота, градусы<input v-model="tps_step" type="number" min="0.001" max="5" step="0.001" :disabled="tps_busy" /></label>
            <section class="tps-absolute-position" aria-label="Позиционирование по углам">
              <h3>Поворот на заданные углы</h3>
              <div class="tps-absolute-fields">
                <label>Hz, градусы<input v-model="tps_target_hz" type="number" min="0" max="359.999999" step="0.000001" :disabled="tps_busy" /></label>
                <label>V, градусы<input v-model="tps_target_v" type="number" min="0" :max="selected_tps_is_kolida ? 359.999999 : 179.999999" step="0.000001" :disabled="tps_busy" /></label>
                <button class="btn btn-primary" type="button" :disabled="!tps_target_is_valid || tps_busy || !selected_tps_capabilities.aiming"
                  @click="run_absolute_tps_position">Повернуть</button>
              </div>
              <p class="muted">Абсолютное угловое позиционирование. Поиск отражателя, ATR и измерения не запускаются.</p>
            </section>
            <div class="tps-remote-pad" aria-label="Пульт поворота">
              <span></span><button class="btn" type="button" :disabled="!selected_tps_capabilities.aiming || !tps_step_is_valid || tps_busy" aria-label="Наклон вверх" @click="run_tps_control('up')">▲</button><span></span>
              <button class="btn" type="button" :disabled="!selected_tps_capabilities.aiming || !tps_step_is_valid || tps_busy" aria-label="Поворот влево" @click="run_tps_control('left')">◀</button>
              <span class="tps-pad-center">ШАГ</span>
              <button class="btn" type="button" :disabled="!selected_tps_capabilities.aiming || !tps_step_is_valid || tps_busy" aria-label="Поворот вправо" @click="run_tps_control('right')">▶</button>
              <span></span><button class="btn" type="button" :disabled="!selected_tps_capabilities.aiming || !tps_step_is_valid || tps_busy" aria-label="Наклон вниз" @click="run_tps_control('down')">▼</button><span></span>
            </div>
            <button v-if="selected_tps_capabilities.parking" class="btn btn-danger tps-park-button" type="button" :disabled="tps_busy" @click="run_tps_control('park')">Парковка</button>
            <p v-if="tps_busy" class="muted" role="status">Ожидание подтверждения от тахеометра…</p>
            <p v-if="tps_message" class="notice" role="status">{{ tps_message }}</p>
            <p v-if="tps_error" class="notice notice-error" role="alert">{{ tps_error }}</p>
            <p v-if="tps_last_angles" class="muted">Последние подтверждённые углы: Hz {{ tps_last_angles[0].toFixed(6) }} рад · V {{ tps_last_angles[1].toFixed(6) }} рад</p>
            <p v-if="!selected_tps_capabilities.aiming" class="notice notice-error">Этот драйвер не предоставляет позиционирование.</p>
          </section>
        </div>
      </Teleport>
      <div v-if="!loading" class="config-layout">
        <section class="panel config-list">
          <h2 class="config-fixed-heading">Поля конфигурации</h2>
          <div class="config-section-heading">
            <span class="muted">Записей: {{ config_rows.length }}</span>
            <div class="config-actions">
              <button v-if="can_create_entry" class="btn btn-primary" type="button" @click="open_create_entry">＋ {{ section === 'devices' ? (device_kind === 'sensor' ? 'Добавить датчик вручную' : 'Добавить тахеометр вручную') : 'Добавить запись' }}</button>
              <button v-if="['devices','points','cycles','setups'].includes(section) && selected" class="btn" type="button" :disabled="saving" @click="delete_entry">Удалить запись</button>
              <button v-if="['points','cycles','setups'].includes(section)" class="btn" type="button" :disabled="saving" @click="reset_section(section as 'points' | 'cycles' | 'setups')">Сбросить раздел</button>
              <button v-if="['points','cycles','setups'].includes(section)" class="btn" type="button" :disabled="saving" @click="reset_section('all')">Полный сброс</button>
            </div>
          </div>
          <p v-if="!entries.length" class="muted">Записей пока нет. Создайте первую запись кнопкой выше.</p>
          <label v-if="is_collection && entries.length">
            <span class="field-label">Запись</span>
            <CompactSelect v-model="selected_id" :options="entry_select_options" placeholder="Выберите запись"
              aria-label="Запись конфигурации" @update:model-value="choose_entry" />
          </label>
          <details v-if="selected" class="config-collapse config-values-collapse">
            <summary>Поля и значения</summary>
          <div class="config-table-wrap">
            <table class="config-table">
              <thead><tr><th>Поле</th><th>Тип</th><th>Значение</th></tr></thead>
              <tbody>
                <tr v-for="row in config_rows" :key="row.path">
                  <td><span class="field-path">{{ row.path }}</span><small>{{ field_labels.get(row.path) ?? 'Дополнительное поле' }}</small></td>
                  <td><span class="type-chip">{{ row.type }}</span></td>
                  <td class="value-cell">{{ row.value }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          </details>
        </section>
        <details v-if="selected" class="config-collapse">
          <summary>Изменить поле</summary>
        <section class="panel form config-editor">
          
          <label>
            <span class="field-label">Поле для изменения</span>
            <CompactSelect v-model="field_path" :options="field_options.map((field) => ({ value: field.path, label: `${field.label} · ${field.path}` }))"
              placeholder="Выберите поле" aria-label="Поле конфигурации" @update:model-value="choose_field" />
          </label>
          <label v-if="field_is_boolean">
            <span class="field-label">Новое значение</span>
            <span class="boolean-editor"><input v-model="editor_boolean" type="checkbox" /> {{ editor_boolean ? 'Включено' : 'Выключено' }}</span>
          </label>
          <label v-else-if="field_is_number">
            <span class="field-label">Новое значение</span>
            <input v-model="editor_number" type="text" inputmode="decimal" autocomplete="off" />
          </label>
          <div v-else-if="field_is_array" class="array-editor">
            <span class="field-label">Элементы списка</span>
            <div v-for="(_item, index) in editor_array" :key="index" class="array-item">
              <input v-model="editor_array[index]" :aria-label="`Элемент ${index + 1}`" />
              <button class="btn" type="button" @click="editor_array.splice(index, 1)">Удалить</button>
            </div>
            <button class="btn" type="button" @click="editor_array.push('')">Добавить элемент</button>
          </div>
          <label v-else-if="props.section === 'devices' && field_path === 'driver'">
            <span class="field-label">Драйвер из реестра Field_Node</span>
            <CompactSelect v-if="field_enum_options.length" v-model="editor_text" :options="field_enum_select_options"
              placeholder="Выберите зарегистрированный драйвер" aria-label="Драйвер устройства" />
            <select v-else disabled aria-label="Драйвер устройства">
              <option>Каталог драйверов не загружен</option>
            </select>
            <small v-if="selected_patch_driver?.description" class="muted">{{ selected_patch_driver.description }}</small>
            <small v-if="driver_catalog_error" class="notice notice-error">Каталог драйверов: {{ driver_catalog_error }}</small>
            <small v-else-if="!available_patch_drivers.length" class="notice notice-error">
              Нет доступных описаний драйверов этой категории. Проверьте образ Field_Node и каталог sensors.
            </small>
          </label>
          <label v-else-if="field_enum_options.length">
            <span class="field-label">Вариант</span>
            <CompactSelect v-model="editor_text" :options="field_enum_select_options" placeholder="Выберите вариант"
              aria-label="Новое значение" />
          </label>
          <label v-else-if="typeof selected_field_value === 'string' || selected_field_value === undefined">
            <span class="field-label">Новое значение</span>
            <input v-model="editor_text" :type="field_is_secret ? 'password' : 'text'" autocomplete="new-password" />
          </label>
          <label v-else>
            <span class="field-label">Сложная структура (JSON)</span>
            <textarea v-model="patch_json" rows="7" spellcheck="false"></textarea>
            <div v-if="selected_field_value !== undefined" class="json-preview">
              <span class="field-label">Текущее значение — структура JSON</span>
              <JsonTreeViewer :value="redact_secrets(selected_field_value)" />
            </div>
          </label>
          <div class="button-row">
            <button class="btn" type="button" :disabled="saving || loading || !field_path.trim() || !selected" @click="stage_current_field">Добавить поле в пакет</button>
            <button class="btn btn-primary" type="button" :disabled="saving || loading || !Object.keys(pending_patch).length" @click="apply_pending_patch">{{ saving ? 'Сохранение…' : `Сохранить пакет (${Object.keys(pending_patch).length})` }}</button>
            <button class="btn" type="button" :disabled="!Object.keys(pending_patch).length || saving" @click="pending_patch = {}">Очистить пакет</button>
          </div>
          <p v-if="Object.keys(pending_patch).length" class="muted">Подготовлены изменения: {{ JSON.stringify(pending_patch) }}</p>
          <button class="btn" type="button"
            :disabled="saving || loading || !field_path.trim() || !selected
              || (props.section === 'devices' && field_path === 'driver' && !available_patch_drivers.length)"
            @click="save">Сохранить только текущее поле</button>
        </section>
        </details>
        <details v-if="creating" class="config-collapse" open>
          <summary>Новая запись</summary>
        <section class="panel form config-create">
          <div class="config-section-heading"><button class="btn" type="button" @click="creating = false">Отмена</button></div>
          <p class="muted">Создаётся новая запись целиком. Проверьте идентификатор, обязательные связи и параметры перед сохранением.</p>
          <label><span class="field-label">Идентификатор</span><input v-model="create_id" autocomplete="off" /></label>
          <label><span class="field-label">Название</span><input v-model="create_name" autocomplete="off" /></label>
          <template v-if="section === 'devices'">
            <label><span class="field-label">Тип прибора</span><CompactSelect v-model="create_device_kind" :options="[{value:'tps',label:'Тахеометр'},{value:'sensor',label:'Датчик'}]" /></label>
            <label class="wide">
              <span class="field-label">Драйвер {{ create_device_kind === 'sensor' ? 'датчика' : 'тахеометра' }}</span>
              <select v-model="create_driver" :disabled="create_drivers_loading || !available_create_drivers.length" required>
                <option value="" disabled>{{ create_drivers_loading ? 'Загрузка каталога…' : 'Выберите драйвер Field_Node' }}</option>
                <option v-for="driver in available_create_drivers" :key="driver.key" :value="driver.key">
                  {{ driver.name }} · {{ driver.key }}
                </option>
              </select>
              <small v-if="selected_create_driver?.description" class="muted">{{ selected_create_driver.description }}</small>
              <small v-else-if="!create_drivers_loading && !available_create_drivers.length" class="notice notice-error">
                {{ driver_catalog_error || 'В реестре Field_Node нет драйверов этой категории.' }}
              </small>
            </label>
            <label v-if="is_creating_kolida"><span class="field-label">Серийный номер KTS-591 · последовательный порт</span>
              <input v-model.trim="kolida_serial" inputmode="numeric" autocomplete="off" required />
            </label>
            <label v-else><span class="field-label">Тип подключения</span><CompactSelect v-model="create_connection_type" :options="[{value:'serial',label:'Последовательный порт'},{value:'tcp',label:'TCP/IP'}]" /></label>
            <label v-if="selected_create_driver?.supports_auto_activation === true" class="boolean-editor"><input v-model="create_auto_activate" type="checkbox" /> Автоматическая активация прибора <small>Field_Node выполнит процедуру активации, предусмотренную выбранным драйвером, при подключении или инициализации.</small></label>
            <p v-else-if="create_device_kind === 'tps' && create_driver" class="muted">Выбранный драйвер не объявляет поддержку автоматической активации. Leica GeoCOM-команды отправляться не будут.</p>
            <template v-if="create_connection_type === 'serial'"><label><span class="field-label">Порт</span><input v-model="create_serial_port" /></label><label><span class="field-label">Скорость (baud)</span><input v-model="create_baud" type="number" /></label><label><span class="field-label">Адрес шины</span><input v-model="create_bus_address" type="number" /></label></template>
            <template v-else><label><span class="field-label">IP / Host</span><input v-model="create_host" /></label><label><span class="field-label">TCP-порт</span><input v-model="create_port" type="number" /></label></template>
            <p class="muted">Новая запись сохраняется выключенной. Setup будет создан автоматически с ID устройства. Точка в Setup не назначается: её можно выбрать позже в разделе Setups.</p>
          </template>
          <template v-else-if="section === 'cycles'">
            <label><span class="field-label">Тип цикла</span><select v-model="create_cycle_type"><option value="leica">Тахеометр</option><option value="sensors">Датчики</option></select></label>
            <label><span class="field-label">Интервал, секунд</span><input v-model="create_interval" type="number" min="1" step="1" /></label>
            <label v-if="create_cycle_type === 'leica'"><span class="field-label">Тахеометр</span><CompactSelect v-model="create_device_id" :options="create_devices.filter(d => ['tps','leica','total_station'].includes(String(d.kind ?? '').toLowerCase())).map(d => ({ value: String(d.id ?? ''), label: String(d.name ?? d.id ?? '') }))" placeholder="Выберите тахеометр" /></label>
            <label v-if="create_cycle_type === 'leica'"><span class="field-label">Face для цикла</span><select v-model="create_face_mode"><option value="face_i">Только Face I</option><option value="face_ii">Только Face II</option><option value="per_point_two_face">Оба Face</option></select><small class="muted">Измерения будут выполняться только в выбранном круге или в обоих кругах для каждой точки.</small></label>
            <p v-if="is_kolida_cycle" class="notice">KTS-591 · стояние {{ create_device_id }}.
              Для запуска обучите все пункты.</p>
            <label v-if="create_cycle_type === 'sensors'"><span class="field-label">Датчики (ID через запятую)</span><input :value="create_sensor_ids.join(', ')" @input="create_sensor_ids = ($event.target as HTMLInputElement).value.split(',').map(v => v.trim()).filter(Boolean)" placeholder="sensor-01, sensor-02" /></label>
            <div v-if="create_cycle_type === 'leica'" class="create-check-list"><span class="field-label">Точки цикла</span><label v-for="point in create_points" :key="String(point.id)" class="create-check"><input v-model="create_point_ids" type="checkbox" :value="String(point.id)" /><span class="create-check-name">{{ point.name ?? point.id }}</span></label><p v-if="!create_points.length" class="muted">Сначала добавьте хотя бы одну контрольную точку.</p></div>
            <label class="boolean-editor"><input v-model="create_enabled" type="checkbox" /> Включить цикл сразу после создания</label>
          </template>
          <template v-else-if="section === 'setups'">
            <label><span class="field-label">Северная координата</span><input v-model="create_northing" type="number" step="any" /></label>
            <label><span class="field-label">Восточная координата</span><input v-model="create_easting" type="number" step="any" /></label>
            <label><span class="field-label">Высота</span><input v-model="create_height" type="number" step="any" /></label>
          </template>
          <template v-else-if="section === 'points'">
            <label class="boolean-editor"><input v-model="create_point_learn_only" type="checkbox" /> Learned_only (learn_only) — точка создаётся без координат и предназначена для ручного Learn</label>
            <div v-if="!create_point_learn_only" class="point-coordinate-fields">
              <label><span class="field-label">Northing, м</span><input v-model="create_point_northing" type="number" step="any" required /></label>
              <label><span class="field-label">Easting, м</span><input v-model="create_point_easting" type="number" step="any" required /></label>
              <label><span class="field-label">Height, м</span><input v-model="create_point_height" type="number" step="any" required /></label>
            </div>
            <div class="point-coordinate-fields">
              <label><span class="field-label">targetHeight, м</span><input v-model="create_point_target_height" type="number" step="any" /></label>
              <label><span class="field-label">reflector_height_m, м</span><input v-model="create_point_reflector_height" type="number" step="any" /></label>
              <label><span class="field-label">lens_shift_mm, мм</span><input v-model="create_point_lens_shift" type="number" step="any" /></label>
            </div>
            <p class="muted">Параметры отражателя и линзы доступны для обоих типов точек. При выключенном Learned_only все три координаты обязательны.</p>
          </template>
          <p v-else class="muted">Настройте параметры нового стояния.</p>
          <button class="btn btn-primary" :disabled="saving || loading" @click="create_entry">{{ saving ? 'Создание…' : 'Создать запись' }}</button>
        </section>
        </details>
      </div>
      <StationResultPanel v-if="output_result !== null" title="Ответ станции" :result="output_result" />
    </template>
    <div v-if="delete_dialog_open && delete_target" class="delete-confirm-backdrop" role="presentation">
      <section class="panel delete-confirm" role="dialog" aria-modal="true" aria-labelledby="delete-device-title">
        <h2 id="delete-device-title">Удалить устройство {{ delete_target.id }}?</h2>
        <p>Конфигурация устройства будет удалена со станции, драйвер остановлен, а ссылки в циклах очищены. История измерений сохранится.</p>
        <div class="delete-impact"><b>Связанные объекты</b><ul v-if="delete_impact.length"><li v-for="item in delete_impact" :key="item">{{ item }}</li></ul><p v-else class="muted">Связанных объектов не найдено.</p></div>
        <label class="create-check"><input v-model="delete_setup_choice" type="checkbox" /> Удалить также связанный Setup</label>
        <p class="muted">По умолчанию Setup сохраняется вместе с его ID и параметрами.</p>
        <div class="config-actions"><button class="btn" type="button" :disabled="saving" @click="delete_dialog_open = false; delete_target = null; delete_impact = []">Отмена</button><button class="btn btn-primary" type="button" :disabled="saving" @click="execute_delete(delete_target!.section, delete_target!.id, delete_setup_choice)">{{ saving ? 'Удаление…' : 'Удалить устройство' }}</button></div>
      </section>
    </div>
  </section>
</template>

<style scoped>

.tps-config-controls { display:grid; gap:10px; margin-bottom:14px; }
.tps-config-heading,.tps-modal-header { display:flex; align-items:center; justify-content:space-between; gap:14px; }
.tps-config-heading h2,.tps-modal-header h2,.tps-modal-header p { margin:0; }
.tps-config-actions { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
.tps-config-controls .btn-danger,.tps-park-button { background:var(--danger,#a83232); color:#fff; }
.tps-modal-backdrop { position:fixed; inset:0; z-index:2200; display:grid; place-items:center; padding:16px; background:rgba(8,16,26,.62); }
.tps-remote-modal { width:min(520px,100%); max-height:90vh; overflow:auto; display:grid; gap:16px; padding:22px; border-radius:16px; background:var(--surface,#fff); box-shadow:0 24px 80px rgba(0,0,0,.35); }
.tps-face-control { display:grid; gap:9px; padding:12px; border:1px solid var(--border,#d8dee6); border-radius:10px; background:var(--surface-subtle,#f6f8fa); }
.tps-face-actions { display:flex; flex-wrap:wrap; gap:8px; }
.tps-face-known { font-weight:700; color:var(--success,#16834a); }
.tps-face-unknown { font-weight:700; color:var(--danger,#a83232); }
.tps-step-field { display:grid; gap:6px; }
.tps-step-field input { width:100%; }
.tps-remote-pad { display:grid; grid-template-columns:repeat(3,minmax(54px,1fr)); gap:10px; width:min(100%,290px); margin:0 auto; }
.tps-remote-pad .btn { min-height:62px; font-size:22px; touch-action:manipulation; }
.tps-pad-center { display:grid; place-items:center; font-size:11px; font-weight:700; color:var(--text-secondary); }
.tps-park-button { width:100%; }
@media(max-width:600px) { .tps-config-heading,.tps-modal-header { align-items:flex-start; } .tps-config-heading { flex-direction:column; } }

.delete-confirm-backdrop { position:fixed; inset:0; z-index:1000; display:grid; place-items:center; padding:16px; background:rgba(0,0,0,.48); }
.delete-confirm { width:min(520px,100%); display:grid; gap:12px; padding:20px; }
.delete-confirm h2,.delete-confirm p { margin:0; }
.config-fixed-heading { margin:0 0 12px; font-size:1rem; font-weight:700; color:var(--text); }
.config-values-collapse { margin-top:12px; }
.config-layout { display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr); gap:14px; align-items:start; min-width:0; width:100%; max-width:100%; }
.config-collapse { min-width:0; width:100%; max-width:100%; }
.config-collapse > summary { cursor:pointer; list-style:none; display:flex; align-items:center; gap:10px; padding:12px 15px; border:1px solid var(--border); border-radius:12px; background:var(--surface); color:var(--text); font-weight:650; }
.config-collapse > summary::-webkit-details-marker { display:none; }
.config-collapse > summary::after { content:'＋'; margin-left:auto; color:var(--text-secondary); }
.config-collapse[open] > summary { border-radius:12px 12px 0 0; border-bottom-color:transparent; }
.config-collapse[open] > summary::after { content:'−'; }
.config-collapse > .panel { border-radius:0 0 12px 12px; margin-top:0; }
.config-layout > *, .config-editor, .config-create, .config-list { min-width:0; width:100%; max-width:100%; box-sizing:border-box; }
.config-editor > label, .config-create > label, .config-editor .array-editor, .config-editor .json-preview { display:grid; grid-template-columns:minmax(0,1fr); min-width:0; width:100%; max-width:100%; }
.config-editor input, .config-editor textarea, .config-editor select, .config-editor .compact-select, .config-editor .compact-select-trigger, .config-create input, .config-create textarea, .config-create select, .config-create .compact-select, .config-create .compact-select-trigger { display:block; width:100%; min-width:0; max-width:100%; box-sizing:border-box; }
.config-editor > .btn, .config-create > .btn, .config-editor .array-editor > .btn { width:100%; min-width:0; max-width:100%; box-sizing:border-box; white-space:normal; overflow-wrap:anywhere; }
.config-editor .array-item .btn { width:auto; flex:0 0 auto; }
.config-editor .compact-select-trigger > span:first-child { min-width:0; max-width:calc(100% - 28px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.config-editor .array-item { display:flex; min-width:0; max-width:100%; }
.config-editor .array-item input { flex:1 1 0; width:1%; }
.config-list h2, .config-editor h2, .config-create h2 { margin-bottom:12px; }
.config-actions { display:flex; flex-wrap:wrap; gap:7px; }
.config-section-heading { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
.config-section-heading h2 { margin:0; }
.config-table-wrap { max-height:560px; overflow:auto; margin-top:12px; border:1px solid var(--border); border-radius:var(--radius); }
.config-table { width:100%; border-collapse:collapse; font-size:13px; }
.config-table th { position:sticky; top:0; z-index:1; padding:10px; text-align:left; background:#dce9f2; color:#20394f; border-bottom:2px solid #b7cbdc; font-weight:750; letter-spacing:.025em; }
.config-table td { padding:9px 10px; border-top:1px solid var(--border); vertical-align:top; }
.config-table td:first-child { min-width:150px; }
.field-path { display:block; font:12px/1.45 var(--font-mono,monospace); overflow-wrap:anywhere; }
.config-table small { display:block; margin-top:3px; color:var(--text-secondary); }
.type-chip { display:inline-block; padding:2px 6px; border-radius:5px; background:var(--surface-subtle); color:var(--text-secondary); font:11px var(--font-mono,monospace); }
.value-cell { min-width:100px; max-width:260px; overflow-wrap:anywhere; white-space:pre-wrap; font:12px/1.5 var(--font-mono,monospace); }
.config-editor, .config-create { display:grid; gap:12px; }
.create-check-list { display:grid; gap:7px; }
.point-coordinate-fields { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; }
.point-coordinate-fields label { display:grid; gap:5px; min-width:0; }
.point-coordinate-fields input { width:100%; min-width:0; box-sizing:border-box; }
@media(max-width:600px) { .point-coordinate-fields { grid-template-columns:minmax(0,1fr); } }
.create-check {
  display:grid;
  grid-template-columns:16px minmax(0,1fr);
  align-items:center;
  gap:10px;
  width:100%;
  min-width:0;
  box-sizing:border-box;
  padding:9px 11px;
  border:1px solid var(--border);
  border-radius:8px;
  cursor:pointer;
  text-align:left;
}
.create-check input[type="checkbox"] {
  display:block;
  width:16px !important;
  min-width:16px;
  height:16px;
  margin:0;
  padding:0;
  flex:none;
  justify-self:start;
}
.create-check-name {
  display:block;
  min-width:0;
  overflow-wrap:anywhere;
  word-break:normal;
  line-height:1.4;
}
.config-editor textarea { width:100%; font:12px/1.5 var(--font-mono,monospace); }
.boolean-editor { display:flex; align-items:center; gap:10px; min-height:42px; }
.array-editor { display:grid; gap:8px; }
.array-item { display:flex; gap:8px; }
.array-item input { min-width:0; flex:1; }
.config-editor select { max-width:100%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
@media(max-width:800px) { .config-layout { grid-template-columns:minmax(0,1fr); } .config-layout > * { width:100%; } .config-editor, .config-create { padding-inline:12px; } }
.tps-absolute-position { display:grid; gap:8px; margin:12px 0; padding:12px; border:1px solid var(--border,#d8e0e8); border-radius:10px; }
.tps-absolute-position h3 { margin:0; font-size:14px; }
.tps-absolute-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) auto; gap:10px; align-items:end; }
.tps-absolute-fields label { display:grid; gap:5px; font-size:12px; }
.tps-absolute-fields input { min-width:0; width:100%; }
@media(max-width:520px) { .tps-absolute-fields { grid-template-columns:repeat(2,minmax(0,1fr)); } .tps-absolute-fields button { grid-column:1/-1; } }
</style>
