<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import type { BasicMeasure, Connection, CoreSensors, InstrumentInfo, MeasurementCycle, OrientationPreprocessing, OrientationRequest, OrientationResponse, Point, PointStatus, Sensor, SensorDriver, TpsStation } from '@/api/types'
import ConnectionEditor from '@/components/connection_editor.vue'
import DataTable, { type Column } from '@/components/data_table.vue'
import PageHeader from '@/components/page_header.vue'
import SensorPollingFields from '@/components/sensor_polling_fields.vue'
import SensorReadings from '@/components/sensor_readings.vue'
import { apply_sensor_polling, build_sensor_polling_draft } from '@/domain/sensor_polling'
import SensorTypePicker from '@/components/sensor_type_picker.vue'
import SensorEditor from '@/components/sensor_editor.vue'
import TpsCreateEditor from '@/components/tps_create_editor.vue'
import { use_resource } from '@/composables/use_resource'
import { use_session_selection } from '@/composables/use_session_selection'
import { use_instrument_action } from '@/composables/use_instrument_action'
import { station_connected, station_connection } from '@/api/station_session'
import {
  activate_station_telescope, aim_station_telescope, park_station_telescope,
  read_station_devices, read_station_sensor_drivers,
  type StationDevice,
} from '@/api/station_client' 
import { format_channel_label, format_connection_label, format_instrument_field_label } from '@/domain/operator_text'

const props = withDefaults(defineProps<{ kind?: 'tps' | 'sensor' }>(), { kind: 'tps' })
const is_tps = computed(() => props.kind === 'tps')

const sensor_columns: Column[] = [
  { key: 'name', label: 'Название', card: 'title' },
  { key: 'driver_label', label: 'Тип' },
  { key: 'point_label', label: 'Пункт' },
  { key: 'connection_label', label: 'Подключение' },
  { key: 'cols_per_obs', label: 'Каналов', numeric: true, precision: 0 },
]

const tps_columns: Column[] = [
  { key: 'point_label', label: 'Пункт стояния', card: 'title' },
  { key: 'zerodir', label: 'Hz₀, рад', numeric: true, precision: 6, card: false },
  { key: 'northing', label: 'N, м', numeric: true },
  { key: 'easting', label: 'E, м', numeric: true },
  { key: 'height', label: 'H, м', numeric: true },
  { key: 'mn', label: 'σN, м', numeric: true, precision: 4, card: false },
  { key: 'me', label: 'σE, м', numeric: true, precision: 4, card: false },
  { key: 'mH', label: 'σH, м', numeric: true, precision: 4, card: false },
  { key: 'connection_label', label: 'Подключение' },
]

/** Which entity the editor column is showing, if any. */
type Editing =
  | { kind: 'none' }
  | { kind: 'sensor'; id: number | null }

const stored_sensor_id = use_session_selection<number | null>('sensor', null)
const editing = ref<Editing>(stored_sensor_id.value === null
  ? { kind: 'none' } : { kind: 'sensor', id: stored_sensor_id.value })
const saved = ref('')
const selected_tps_id = use_session_selection<number | null>('station', null)
const tps_connection_message = ref('')
const tps_motion_result = ref<Pick<BasicMeasure, 'hz_dir' | 'v_dir' | 's_dist'> | null>(null)
const is_orientation_open = ref(false)
const orientation_type = ref<'azimuth' | 'free_station' | 'backsight'>('azimuth')
const candidate_point_id = ref<number | null>(null)
const learned_point_ids = ref<number[]>([])
const orientation_measurements = ref<{
  point_id: number
  hz_dir: number
  s_dist: number
  v_dir: number
}[]>([])
const orientation_preprocessing = ref<OrientationPreprocessing | null>(null)
const orientation_calculation = ref<OrientationResponse | null>(null)
const station_draft = ref({ hi: '', point: '' })
const station_position_error = ref('')
const is_saving_station = ref(false)
const is_calculation_settings_open = ref(false)
const is_saving_calculation_settings = ref(false)
const calculation_settings_error = ref('')
const calculation_settings_draft = ref({
  atmospheric: 'true',
  temperature: '20',
  pressure: '1013.25',
  humidity: '60',
  seaLevel: 'false',
  sensor_height: '0',
  refraction: 'false',
  refraction_k: '0.13',
})
const azimuth = ref('')
const calculated_azimuth = ref<number | null>(null)
const backsight_preview = ref<Awaited<ReturnType<typeof api.preview_backsight>> | null>(null)
const orientation_error = ref('')
const orientation_result = ref('')
const learned_point_to_forget = ref<number | null>(null)
const is_instrument_choice_open = ref(false)
const is_connection_editor_open = ref(false)
const is_connection_first = ref(false)
const new_sensor_editor = ref<InstanceType<typeof SensorEditor> | null>(null)
const new_station_editor = ref<InstanceType<typeof TpsCreateEditor> | null>(null)
const link_editor = ref<InstanceType<typeof ConnectionEditor> | null>(null)

function dismiss_new_instrument(): void {
  if (is_tps.value) new_station_editor.value?.request_cancel()
  else new_sensor_editor.value?.request_cancel()
}

function dismiss_connection_editor(): void {
  if (!link_editor.value?.is_instrument_action_running) link_editor.value?.request_cancel()
}

function cancel_connection_editor(): void {
  is_connection_editor_open.value = false
  if (is_connection_first.value) is_instrument_choice_open.value = false
  is_connection_first.value = false
}

const connection_to_edit = ref<Connection | null>(null)
const connection_link_modes = ref<string[]>()
const new_connection_id = ref<number | null>(null)

function open_connection_editor(record_id?: number, modes?: string[]): void {
  connection_link_modes.value = modes
  connection_to_edit.value = connections.data.value.find((connection) => connection.id === record_id) ?? null
  is_connection_editor_open.value = true
}

function start_instrument(has_new_connection = false): void {
  editing.value = { kind: 'none' }
  new_connection_id.value = null
  is_instrument_choice_open.value = true
  is_connection_first.value = is_tps.value
    && (has_new_connection || !available_connections_for_tps.value.length)
  if (is_connection_first.value) open_connection_editor()
}

function handle_connection_saved(connection: Connection): void {
  is_connection_first.value = false
  connections.data.value = [...connections.data.value.filter((row) => row.id !== connection.id), connection]
  if (is_instrument_choice_open.value) new_connection_id.value = connection.id
  else if (edited_sensor.value) sensor_draft.value.connection = String(connection.id)
  is_connection_editor_open.value = false
}

const is_position_config_open = ref(false)
const sensor_position_point = ref('')
const is_tps_position_config_open = ref(false)
const is_saving_sensor = ref(false)
const polling = ref(build_sensor_polling_draft())
const polling_error = ref('')
const sensor_draft = ref({
  connection: '',
  point: '',
  driver_key: '',
  observation: '',
})
const sensor_test_message = ref('')
const sensor_config_error = ref('')

const connections = use_resource(
  () => api.connections({ limit: 200, order_by: 'name' }),
  [] as Connection[],
)
const sensors = use_resource(
  () => api.sensors({ limit: 200, order_by: 'name' }),
  [] as Sensor[],
)
const sensor_drivers = use_resource(async () => {
  // When a Field_Node session is active, use its live descriptor catalog.
  // The database API remains a fallback for the standalone control-desk mode.
  if (station_connected.value && station_connection.value.token.trim()) {
    return await read_station_sensor_drivers(station_connection.value) as SensorDriver[]
  }
  return api.sensor_drivers()
}, [] as SensorDriver[])
const tps_stations = use_resource(() => api.tps_stations(), [] as TpsStation[])
// Active / default state kept by the Qt-free sensor catalogue (/api/core).
const catalogue = use_resource(() => api.core_sensors(), { tps: [], stream: [] } as CoreSensors)
const catalogue_error = ref('')
const station_tps_devices = ref<StationDevice[]>([])
const station_tps_device_id = ref('')
const tps_control_step = ref('1')
const tps_control_message = ref('')
const tps_control_error = ref('')
const tps_control_running = ref(false)
const tps_control_last_angles = ref<number[] | null>(null)
const points = use_resource(() => api.points({ limit: 1000, order_by: 'name' }), [] as Point[])
const point_statuses = use_resource(() => api.point_statuses({ limit: 100 }), [] as PointStatus[])
const cycles = use_resource(() => api.measurement_cycles({ limit: 1000, descending: true }), [] as MeasurementCycle[])
const { is_running: is_instrument_action_running, run: run_instrument_action } = use_instrument_action()

const point_names = computed(() => {
  const map = new Map<number, string>()
  for (const point of points.data.value) {
    map.set(point.id, point.name)
  }
  return map
})

const connection_names = computed(() => {
  const map = new Map<number, string>()
  for (const connection of connections.data.value) {
    map.set(connection.id, connection.name)
  }
  return map
})
const selected_tps_connection = computed(() =>
  selected_tps.value
    ? connections.data.value.find((connection) => connection.id === selected_tps.value!.connection) ?? null
    : null,
)

const sensor_rows = computed(() =>
  sensors.data.value.map((sensor) => ({
    ...sensor,
    driver_label: sensor_drivers.data.value.find((driver) => driver.key === sensor.driver_key)?.name ?? 'Датчик',
    point_label: point_names.value.get(sensor.point) ?? '—',
    connection_label:
      connection_names.value.get(sensor.connection) ?? '—',
  })),
)
const tps_rows = computed(() =>
  tps_stations.data.value.map((station) => ({
    ...station,
    point_label: station.setup_pnt.name,
    connection_label: connection_names.value.get(station.connection) ?? '—',
  })),
)
const selected_tps = computed(() => tps_stations.data.value.find((station) => station.id === selected_tps_id.value) ?? null)
const field_node_tps_devices = computed(() =>
  station_tps_devices.value.filter((device) =>
    device.enabled && ['tps', 'total_station', 'leica'].includes(device.kind.toLowerCase())),
)
const selected_field_node_tps = computed(() =>
  field_node_tps_devices.value.find((device) => device.id === station_tps_device_id.value) ?? null,
)
const fixed_status_ids = computed(() => new Set(
  point_statuses.data.value
    .filter((status) => status.name.trim().toLowerCase() === 'fixed')
    .map((status) => status.id),
))
const free_status_ids = computed(() => new Set(
  point_statuses.data.value
    .filter((status) => status.name.trim().toLowerCase() === 'free')
    .map((status) => status.id),
))
const orientation_points = computed(() =>
  points.data.value.filter((point) => fixed_status_ids.value.has(point.status)
    && point.decrease_cycle === null && point.id !== selected_tps.value?.pts_id),
)
const free_points = computed(() =>
  points.data.value.filter((point) => free_status_ids.value.has(point.status)),
)
const orientation_residual_rows = computed(() => {
  if (orientation_calculation.value === null) return []
  const names = new Map(points.data.value.map((point) => [point.id, point.name]))
  return orientation_calculation.value.residuals.map((residual) => ({
    ...residual,
    point_name: names.get(residual.point_id) ?? 'Пункт',
  }))
})
const station_standard_deviations = computed(() => {
  const covariance = orientation_calculation.value?.covariance_neh
  if (!covariance || covariance.length < 3) return [null, null, null]
  return [0, 1, 2].map((index) => {
    const variance = covariance[index]?.[index]
    return typeof variance === 'number' && variance >= 0 ? Math.sqrt(variance) : null
  })
})

function open_station_position(): void {
  const station = selected_tps.value
  if (!station) return
  station_draft.value = { hi: String(station.hi), point: String(station.pts_id) }
  station_position_error.value = ''
  is_tps_position_config_open.value = true
}

const selected_sensor_id = computed(() =>
  editing.value.kind === 'sensor' ? editing.value.id : null,
)

const edited_sensor = computed(() => {
  const record_id = selected_sensor_id.value
  return record_id === null ? null : sensors.data.value.find((row) => row.id === record_id) ?? null
})

const device_panel = ref<HTMLElement | null>(null)
watch(selected_sensor_id, (record_id) => { stored_sensor_id.value = record_id })
watch([selected_tps_id, selected_sensor_id], () => {
  tps_connection_message.value = ''
  tps_motion_result.value = null
  if (window.matchMedia?.('(max-width: 1024px)').matches) {
    device_panel.value?.focus({ preventScroll: true })
    device_panel.value?.scrollIntoView({ block: 'start' })
  }
}, { flush: 'post' })

watch([edited_sensor, connections.has_loaded], ([sensor]) => {
  if (!sensor) return
  const connection = connections.data.value.find((row) => row.id === sensor.connection)
  const raw_config = connection?.config_json?.sensor_config
  const config: Record<string, unknown> =
    raw_config && typeof raw_config === 'object' && !Array.isArray(raw_config)
      ? Object.fromEntries(Object.entries(raw_config))
      : {}
  polling.value = build_sensor_polling_draft(config)
  polling_error.value = ''
  sensor_draft.value = {
    connection: String(sensor.connection),
    point: String(sensor.point),
    driver_key: sensor.driver_key ?? '',
    observation: String(config.observation ?? ''),
  }
  sensor_config_error.value = ''
  sensor_test_message.value = ''
})

const selected_sensor_driver = computed(() =>
  sensor_drivers.data.value.find((driver) => driver.key === sensor_draft.value.driver_key) ?? null,
)

const expected_sensor_readings = computed(() =>
  selected_sensor_driver.value?.readings?.[sensor_draft.value.observation] ?? {},
)

const available_connections_for_sensor = computed(() => {
  const current_id = edited_sensor.value?.connection ?? null
  const assigned = new Set([
    ...sensors.data.value.map((sensor) => sensor.connection),
    ...tps_stations.data.value.map((station) => station.connection),
  ])
  return connections.data.value.filter((connection) => connection.id === current_id || (!assigned.has(connection.id) && connection.config_json?.kind !== 'tps'))
})

const editable_sensor_connections = computed(() => available_connections_for_sensor.value.filter((connection) =>
  !selected_sensor_driver.value?.link_modes
    || selected_sensor_driver.value.link_modes.includes(connection.link_mode === 'serial' ? 'rs232' : connection.link_mode)
    || (connection.id === edited_sensor.value?.connection && selected_sensor_driver.value.key === edited_sensor.value.driver_key),
))

watch(selected_sensor_driver, (driver) => {
  if (!driver) return
  update_sensor_driver()
  if (!editable_sensor_connections.value.some((connection) => String(connection.id) === sensor_draft.value.connection)) {
    sensor_draft.value.connection = ''
  }
})

const available_connections_for_tps = computed(() => {
  const assigned = new Set(sensors.data.value.map((sensor) => sensor.connection))
  return connections.data.value.filter((connection) => !assigned.has(connection.id) && connection.config_json?.kind !== 'sensor')
})

function edit(kind: 'sensor', record_id: number | null): void {
  saved.value = ''
  selected_tps_id.value = null
  editing.value = editing.value.kind === kind && editing.value.id === record_id
    ? { kind: 'none' }
    : { kind, id: record_id }
}

function close_editor(): void {
  editing.value = { kind: 'none' }
}

function update_sensor_driver(): void {
  const driver = selected_sensor_driver.value
  if (!driver) {
    sensor_draft.value.observation = ''
    return
  }
  if (!driver.observations.includes(sensor_draft.value.observation)) {
    sensor_draft.value.observation = driver.default_observation ?? driver.observations[0] ?? ''
  }
}

async function save_sensor_configuration(): Promise<boolean> {
  if (!edited_sensor.value) return false
  sensor_config_error.value = ''
  const current_sensor = edited_sensor.value
  const connection = editable_sensor_connections.value.find(
    (row) => row.id === Number(sensor_draft.value.connection),
  )
  if (!connection) {
    sensor_config_error.value = 'Подключение датчика недоступно.'
    return false
  }
  const raw_config = connection.config_json?.sensor_config
  const config: Record<string, unknown> =
    sensor_draft.value.driver_key === current_sensor.driver_key
      && raw_config !== null
      && typeof raw_config === 'object'
      && !Array.isArray(raw_config)
      ? Object.fromEntries(Object.entries(raw_config))
      : {}
  if (sensor_draft.value.observation) config.observation = sensor_draft.value.observation
  polling_error.value = apply_sensor_polling(config, polling.value)
  if (polling_error.value) return false
  is_saving_sensor.value = true
  try {
    const sensor = await api.update_sensor(current_sensor.id, {
      name: current_sensor.name,
      cols_per_obs: current_sensor.cols_per_obs,
      point: Number(sensor_draft.value.point),
      connection: Number(sensor_draft.value.connection),
      driver_key: sensor_draft.value.driver_key || null,
    })
    await api.update_connection(connection.id, {
      config_json: {
        ...(connection.config_json ?? {}),
        kind: 'sensor',
        sensor_config: config,
      },
    })
    await connections.reload()
    await sensors.reload()
    editing.value = { kind: 'sensor', id: sensor.id }
    saved.value = `Датчик «${sensor.name}» сохранён`
    return true
  } catch (cause) {
    sensor_config_error.value =
      cause instanceof ApiError ? cause.message : 'Не удалось сохранить настройки датчика.'
    return false
  } finally {
    is_saving_sensor.value = false
  }
}

async function test_edited_sensor(): Promise<void> {
  const sensor = edited_sensor.value
  if (!sensor) return
  sensor_test_message.value = ''
  try {
    const result = await run_instrument_action(() => api.test_sensor(sensor.id))
    if (!result || edited_sensor.value?.id !== sensor.id) return
    sensor_test_message.value = result.ok ? 'Датчик отвечает.' : 'Датчик не ответил. Проверьте питание и подключение.'
  } catch (cause) {
    if (edited_sensor.value?.id !== sensor.id) return
    sensor_test_message.value =
      cause instanceof ApiError ? cause.message : 'Не удалось проверить связь с датчиком.'
  }
}

async function handle_sensor_saved(sensor: Sensor): Promise<void> {
  await set_connection_kind(sensor.connection, 'sensor')
  await sensors.reload()
  editing.value = { kind: 'sensor', id: sensor.id }
  saved.value = `Датчик «${sensor.name}» сохранён`
}

async function handle_new_sensor_saved(sensor: Sensor): Promise<void> {
  await handle_sensor_saved(sensor)
  is_instrument_choice_open.value = false
}

async function handle_tps_saved(station: TpsStation): Promise<void> {
  await set_connection_kind(station.connection, 'tps')
  await Promise.all([tps_stations.reload(), points.reload()])
  selected_tps_id.value = station.id
  editing.value = { kind: 'none' }
  is_instrument_choice_open.value = false
  saved.value = 'Станция сохранена'
}

function forget_point(): void {
  if (learned_point_to_forget.value !== null) {
    const point_id = learned_point_to_forget.value
    learned_point_ids.value = learned_point_ids.value.filter((record_id) => record_id !== point_id)
    orientation_measurements.value = orientation_measurements.value.filter(
      (measurement) => measurement.point_id !== point_id,
    )
    orientation_preprocessing.value = null
    orientation_calculation.value = null
    learned_point_to_forget.value = null
  }
}

function toggle_tps(record_id: number): void {
  editing.value = { kind: 'none' }
  selected_tps_id.value = selected_tps_id.value === record_id ? null : record_id
}

function parse_azimuth(value: string): number | null {
  const trimmed = value.trim()
  const match = /^(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:[.,]\d+)?)\s*["″]$/.exec(trimmed)
    ?? /^(\d{1,3})\s+(\d{1,2})\s+(\d{1,2}(?:[.,]\d+)?)$/.exec(trimmed)
    ?? /^(\d{3})(\d{2})(\d{2}(?:[.,]\d+)?)$/.exec(trimmed)
  if (!match) return null
  const [, degrees, minutes, seconds] = match
  const degree_value = Number(degrees)
  const minute_value = Number(minutes)
  const second_value = Number(seconds.replace(',', '.'))
  if (degree_value > 360 || minute_value >= 60 || second_value >= 60 || (degree_value === 360 && (minute_value !== 0 || second_value !== 0))) return null
  return (degree_value + minute_value / 60 + second_value / 3600) * Math.PI / 180
}

function normalise_angles(value: number): number {
  const full_turn = 2 * Math.PI
  return ((value % full_turn) + full_turn) % full_turn
}

async function calculate_azimuth(): Promise<void> {
  const station = selected_tps.value
  if (!station) return
  const radians = parse_azimuth(azimuth.value)
  calculated_azimuth.value = null
  orientation_error.value = radians === null ? 'Проверьте дирекционный угол. Минуты и секунды должны быть меньше 60.' : ''
  if (radians === null) {
    calculated_azimuth.value = null
    return
  }
  try {
    const measurement = await run_instrument_action(() => api.make_measure(station.connection, false))
    if (!measurement) return
    calculated_azimuth.value = normalise_angles(measurement.hz_dir - radians)
  } catch {
    orientation_error.value = 'Не удалось считать направление тахеометра.'
    calculated_azimuth.value = null
  }
}

async function apply_azimuth(): Promise<void> {
  const station = selected_tps.value
  const zerodir = orientation_type.value === 'backsight'
    ? backsight_preview.value?.zerodir_rad : calculated_azimuth.value
  if (station === null || zerodir == null) return

  orientation_error.value = ''
  is_saving_station.value = true
  try {
    await api.update_tps_setup(station.id, { zerodir })
    await tps_stations.reload()
    saved.value = `Станция «${station.setup_pnt.name}» ориентирована`
    cancel_orientation()
  } catch (cause) {
    orientation_error.value = cause instanceof ApiError ? cause.message : 'Не удалось сохранить ориентирование.'
  } finally {
    is_saving_station.value = false
  }
}

function _build_orientation_request(): OrientationRequest | null {
  if (selected_tps.value === null || orientation_measurements.value.length < 2) return null
  const point_ids = new Set(orientation_measurements.value.map((measurement) => measurement.point_id))
  const control_points = points.data.value
    .filter((point) => point_ids.has(point.id))
    .map((point) => ({
      id: point.id,
      name: point.name,
      init_northing: point.init_northing,
      init_easting: point.init_easting,
      init_height: point.init_height,
      reflector_const: point.reflector_const,
      hv: point.hv,
      status: point.status,
    }))
  if (control_points.length < 2) {
    orientation_result.value = 'Выбранные опорные пункты недоступны.'
    return null
  }
  const station = selected_tps.value
  return {
    setup: {
      id: station.id,
      northing: station.northing,
      easting: station.easting,
      height: station.height,
      zerodir: station.zerodir,
      hi: station.hi,
      pts_id: station.pts_id,
      cycle: station.cycle,
      connection: station.connection,
    },
    points: control_points,
    measurements: orientation_measurements.value.map((measurement) => ({
      ...measurement,
      setup_id: station.id,
    })),
  }
}

async function calculate_orientation(): Promise<void> {
  if (orientation_type.value !== 'free_station') {
    orientation_result.value = 'Выберите способ «Свободная станция».'
    return
  }
  if (selected_tps.value === null || orientation_measurements.value.length < 2) {
    orientation_result.value = 'Измерьте хотя бы два опорных пункта.'
    return
  }

  try {
    const request = _build_orientation_request()
    if (!request) return
    const estimate = await run_instrument_action(() => api.preprocess_tps_orientation(request))
    if (!estimate) return
    orientation_preprocessing.value = estimate
    orientation_calculation.value = null
    orientation_result.value = 'Проверьте предварительное положение станции перед уравниванием.'
  } catch (cause) {
    orientation_preprocessing.value = null
    orientation_calculation.value = null
    orientation_result.value = cause instanceof ApiError ? cause.message : 'Не удалось выполнить предварительный расчёт.'
  }
}

async function adjust_orientation(): Promise<void> {
  const request = _build_orientation_request()
  if (!request || orientation_preprocessing.value === null) {
    orientation_result.value = 'Выполните предварительный расчёт и проверьте положение станции.'
    return
  }
  try {
    const result = await run_instrument_action(() => api.orientate_tps(request))
    if (!result) return
    orientation_calculation.value = result
    orientation_result.value = `Станция рассчитана по опорным пунктам: ${orientation_measurements.value.length}`
  } catch (cause) {
    orientation_calculation.value = null
    orientation_result.value = cause instanceof ApiError ? cause.message : 'Не удалось рассчитать положение станции.'
  }
}

async function measure_orientation(): Promise<void> {
  const station = selected_tps.value
  const point_id = candidate_point_id.value
  if (station === null || point_id === null) return
  backsight_preview.value = null
  orientation_result.value = ''
  try {
    if (orientation_type.value === 'backsight') {
      backsight_preview.value = await run_instrument_action(async () => {
        const measurement = await api.make_measure(station.connection)
        return api.preview_backsight(station.id, point_id, measurement)
      }) ?? null
      return
    }
    const measurement = await run_instrument_action(() => api.make_measure(station.connection))
    if (!measurement) return
    orientation_result.value = `Горизонтальный угол ${measurement.hz_dir.toFixed(4)} рад, вертикальный ${measurement.v_dir.toFixed(4)} рад, расстояние ${measurement.s_dist.toFixed(3)} м`
    if (!learned_point_ids.value.includes(point_id)) {
      learned_point_ids.value.push(point_id)
    }
    orientation_measurements.value = orientation_measurements.value.filter(
      (item) => item.point_id !== point_id,
    )
    orientation_measurements.value.push({
      point_id: point_id,
      hz_dir: measurement.hz_dir,
      s_dist: measurement.s_dist,
      v_dir: measurement.v_dir,
    })
    orientation_preprocessing.value = null
    orientation_calculation.value = null
  } catch (cause) {
    orientation_result.value = cause instanceof ApiError ? cause.message : 'Не удалось выполнить измерение выбранным тахеометром.'
  }
}

async function apply_orientation(): Promise<void> {
  if (selected_tps.value === null || orientation_calculation.value === null) {
    orientation_result.value = 'Сначала рассчитайте положение станции.'
    return
  }
  is_saving_station.value = true
  try {
    const setup = orientation_calculation.value.setup
    const station = selected_tps.value
    await api.save_orientation(station.id, {
      northing: setup.northing,
      easting: setup.easting,
      height: setup.height,
      zerodir: setup.zerodir ?? null,
      hi: setup.hi,
      mn: setup.mn ?? undefined,
      me: setup.me ?? undefined,
      mH: setup.mH ?? undefined,
    }, orientation_measurements.value.map(({ hz_dir, s_dist, v_dir, point_id }) => ({
      hz_dir, s_dist, v_dir, point_id,
    })))
    await tps_stations.reload()
    saved.value = `Станция «${station.setup_pnt.name}» ориентирована. Сохранено наблюдений: ${orientation_measurements.value.length}`
    cancel_orientation()
  } catch (cause) {
    orientation_result.value = cause instanceof ApiError ? cause.message : 'Не удалось сохранить положение станции.'
  } finally {
    is_saving_station.value = false
  }
}

function reset_orientation(): void {
  learned_point_ids.value = []
  orientation_measurements.value = []
  candidate_point_id.value = null
  learned_point_to_forget.value = null
  orientation_calculation.value = null
  orientation_preprocessing.value = null
  backsight_preview.value = null
  orientation_result.value = ''
  orientation_error.value = ''
  calculated_azimuth.value = null
}

function cancel_orientation(): void {
  reset_orientation()
  is_orientation_open.value = false
}

function open_orientation(): void {
  is_tps_position_config_open.value = false
  reset_orientation()
  azimuth.value = ''
  is_orientation_open.value = true
}

function _format_calculation_boolean(value: unknown, fallback: boolean): string {
  if (value === undefined || value === null) return String(fallback)
  if (typeof value === 'boolean') return String(value)
  if (value === 1 || value === '1' || value === 'true') return 'true'
  if (value === 0 || value === '0' || value === 'false') return 'false'
  return ''
}

function _format_calculation_number(value: unknown, fallback: number): string {
  if (value === undefined || value === null) return String(fallback)
  if (typeof value === 'number' || typeof value === 'string') return String(value)
  return ''
}

function open_calculation_settings(): void {
  const config = selected_tps_connection.value?.config_json ?? {}
  const humidity = _format_calculation_number(config.edm_humidity, 0.6)
  const humidity_value = Number(humidity)
  calculation_settings_draft.value = {
    atmospheric: _format_calculation_boolean(config.edm_atmospheric, true),
    temperature: _format_calculation_number(config.edm_temperature, 20),
    pressure: _format_calculation_number(config.edm_pressure, 1013.25),
    humidity: Number.isFinite(humidity_value)
      ? String(humidity_value <= 1 ? humidity_value * 100 : humidity_value)
      : humidity,
    seaLevel: _format_calculation_boolean(config.edm_sea_level, false),
    sensor_height: _format_calculation_number(config.sensor_height, 0),
    refraction: _format_calculation_boolean(config.refraction_enabled, false),
    refraction_k: _format_calculation_number(config.refraction_k, 0.13),
  }
  calculation_settings_error.value = ''
  is_calculation_settings_open.value = true
}

async function save_calculation_settings(): Promise<void> {
  const connection = selected_tps_connection.value
  if (!connection) {
    calculation_settings_error.value = 'Не найдено подключение выбранного тахеометра.'
    return
  }
  const draft = calculation_settings_draft.value
  const temperature = Number(draft.temperature)
  const pressure = Number(draft.pressure)
  const humidity = Number(draft.humidity)
  const sensor_height = Number(draft.sensor_height)
  const refraction_k = Number(draft.refraction_k)
  if (
    draft.atmospheric === ''
    || draft.seaLevel === ''
    || draft.refraction === ''
    || [draft.temperature, draft.pressure, draft.humidity, draft.sensor_height, draft.refraction_k]
      .some((value) => value.trim() === '')
    || [temperature, pressure, humidity, sensor_height, refraction_k].some((value) => !Number.isFinite(value))
    || humidity < 0
    || humidity > 100
  ) {
    calculation_settings_error.value = 'Проверьте числовые поля и укажите влажность от 0 до 100%.'
    return
  }

  is_saving_calculation_settings.value = true
  calculation_settings_error.value = ''
  try {
    await api.update_connection(connection.id, {
      config_json: {
        ...(connection.config_json ?? {}),
        edm_atmospheric: draft.atmospheric === 'true',
        edm_temperature: temperature,
        edm_pressure: pressure,
        edm_humidity: humidity / 100,
        edm_sea_level: draft.seaLevel === 'true',
        sensor_height: sensor_height,
        refraction_enabled: draft.refraction === 'true',
        refraction_k: refraction_k,
      },
    })
    await connections.reload()
    is_calculation_settings_open.value = false
    saved.value = 'Поправки расчёта сохранены'
  } catch (cause) {
    calculation_settings_error.value =
      cause instanceof ApiError ? cause.message : 'Не удалось сохранить поправки расчёта.'
  } finally {
    is_saving_calculation_settings.value = false
  }
}

async function save_station(): Promise<void> {
  const station = selected_tps.value
  if (!station || is_saving_station.value) return
  const point_id = Number(station_draft.value.point)
  const point = points.data.value.find((item) => item.id === point_id)
  const height_text = station_draft.value.hi.trim().replace(',', '.')
  const hi = Number(height_text)
  station_position_error.value = ''
  if (point_id !== station.pts_id && !point) {
    station_position_error.value = 'Выберите пункт стояния.'
    return
  }
  if (!height_text || !Number.isFinite(hi) || hi < 0) {
    station_position_error.value = 'Укажите высоту прибора в метрах.'
    return
  }
  const position = point && point.id !== station.pts_id ? {
    pts_id: point.id,
    northing: point.init_northing,
    easting: point.init_easting,
    height: point.init_height,
    mn: point.m_in ?? 0.001,
    me: point.m_ie ?? 0.001,
    mH: point.m_iH ?? 0.002,
    zerodir: null,
  } : {}

  is_saving_station.value = true
  try {
    await api.update_tps_setup(station.id, { hi, ...position })
    await tps_stations.reload()
    is_tps_position_config_open.value = false
    saved.value = 'Станция сохранена'
  } catch (cause) {
    station_position_error.value = cause instanceof ApiError ? cause.message : 'Не удалось сохранить станцию.'
  } finally { is_saving_station.value = false }
}

async function set_connection_kind(connection_id: number, kind: 'tps' | 'sensor'): Promise<void> {
  const connection = connections.data.value.find((item) => item.id === connection_id)
  if (!connection || connection.config_json?.kind === kind) return
  await api.update_connection(connection_id, {
    config_json: { ...(connection.config_json ?? {}), kind },
  })
  await connections.reload()
}

const edited_sensor_state = computed(() =>
  edited_sensor.value ? catalogue.data.value.stream.find((row) => row.id === edited_sensor.value!.id) ?? null : null)

async function catalogue_action(action: () => Promise<unknown>, done: string): Promise<void> {
  catalogue_error.value = ''
  try {
    await action()
    await Promise.all([catalogue.reload(), connections.reload()])
    saved.value = done
  } catch (cause) {
    catalogue_error.value = cause instanceof ApiError ? cause.message : 'Не удалось выполнить действие.'
  }
}

function toggle_sensor(): void {
  const state = edited_sensor_state.value
  if (!state) return
  void catalogue_action(() => api.set_sensor_enabled('stream', state.id, !state.enabled),
    `${state.name} ${state.enabled ? 'выключен' : 'включён'}`)
}

const instrument_info = ref<InstrumentInfo | null>(null)

// Channels a reading carries; a sensor is read with a cycle only when they are registered.
const channel_keys = ref<string[]>([])
const channels_message = ref('')

function show_channels(names: string[]): void {
  channel_keys.value = names
}
const last_reading = ref<Record<string, number> | null>(null)

watch(() => edited_sensor.value?.id, async (record_id) => {
  show_channels([])
  channels_message.value = ''
  last_reading.value = null
  if (record_id === undefined) return
  try {
    const channels = await api.sensor_channels(record_id)
    if (edited_sensor.value?.id === record_id) show_channels(channels.names)
  } catch {
    if (edited_sensor.value?.id === record_id) channels_message.value = 'Не удалось загрузить каналы.'
  }
})

async function read_channels(): Promise<void> {
  const sensor = edited_sensor.value
  if (!sensor) return
  channels_message.value = ''
  try {
    const result = await run_instrument_action(() => api.read_sensor(sensor.id))
    if (!result) return
    if (edited_sensor.value?.id !== sensor.id) return
    last_reading.value = result.values
    channels_message.value = 'Показания получены.'
  } catch (cause) {
    channels_message.value = cause instanceof ApiError ? cause.message : 'Не удалось прочитать датчик.'
  }
}

async function save_channels(): Promise<void> {
  const sensor = edited_sensor.value
  if (!sensor) return
  if (!last_reading.value) return
  const names = Object.keys(last_reading.value)
  if (!names.length) return
  try {
    const saved = await api.save_sensor_channels(sensor.id, names)
    if (edited_sensor.value?.id === sensor.id) {
      show_channels(saved.names)
      channels_message.value = `Сохранено каналов: ${saved.names.length}`
    }
    await sensors.reload()
  } catch (cause) {
    channels_message.value = cause instanceof ApiError ? cause.message : 'Не удалось сохранить каналы.'
  }
}

async function show_instrument_info(): Promise<void> {
  const station = selected_tps.value
  if (!station) return
  catalogue_error.value = ''
  try {
    instrument_info.value = await run_instrument_action(() => api.instrument_info(station.connection)) ?? null
  } catch (cause) {
    catalogue_error.value = cause instanceof ApiError ? cause.message : 'Не удалось прочитать сведения о приборе.'
  }
}

async function run_tps_connection_action(action: 'test' | 'disconnect'): Promise<void> {
  const station = selected_tps.value
  if (!station) return
  catalogue_error.value = ''
  tps_connection_message.value = ''
  try {
    const result = await run_instrument_action(async () => {
      if (action === 'test') {
        const test = await api.test_tps_connection(station.connection)
        return test.ok ? 'Тахеометр ответил.' : 'Тахеометр не ответил.'
      }
      await api.disconnect_tps(station.connection)
      return 'Сеанс связи закрыт.'
    })
    if (result && selected_tps_id.value === station.id) tps_connection_message.value = result
  } catch (cause) {
    if (selected_tps_id.value === station.id) {
      catalogue_error.value = cause instanceof ApiError ? cause.message : 'Не удалось выполнить действие с тахеометром.'
    }
  }
}

async function check_tps_motion(): Promise<void> {
  const station = selected_tps.value
  if (!station) return
  catalogue_error.value = ''
  tps_motion_result.value = null
  try {
    const result = await run_instrument_action(() => api.test_tps_motion(station.connection))
    if (result && selected_tps_id.value === station.id) tps_motion_result.value = result
  } catch (cause) {
    if (selected_tps_id.value === station.id) {
      catalogue_error.value = cause instanceof ApiError ? cause.message : 'Не удалось проверить приводы и снять отсчёт.'
    }
  }
}

async function reload_station_tps_devices(): Promise<void> {
  if (!station_connected.value || !station_connection.value.token.trim()) {
    station_tps_devices.value = []
    station_tps_device_id.value = ''
    return
  }
  try {
    station_tps_devices.value = await read_station_devices(station_connection.value)
    if (!field_node_tps_devices.value.some((device) => device.id === station_tps_device_id.value)) {
      station_tps_device_id.value = field_node_tps_devices.value[0]?.id ?? ''
    }
  } catch (cause) {
    tps_control_error.value = cause instanceof Error ? cause.message : 'Не удалось получить список тахеометров Field_Node.'
  }
}

async function run_tps_control(operation: 'left' | 'right' | 'up' | 'down' | 'activate' | 'park'): Promise<void> {
  const device = selected_field_node_tps.value
  if (!device || !station_connected.value || tps_control_running.value) return
  if (operation === 'park' && !window.confirm('Перевести тахеометр в положение парковки (труба вниз)?')) return
  tps_control_error.value = ''
  tps_control_message.value = ''
  tps_control_running.value = true
  try {
    const step = Number(tps_control_step.value)
    const result = await run_instrument_action(async () => {
      if (operation === 'activate') {
        return activate_station_telescope(station_connection.value, device.id)
      }
      if (operation === 'park') {
        return park_station_telescope(station_connection.value, device.id)
      }
      const horizontal = operation === 'left' ? -step : operation === 'right' ? step : 0
      const vertical = operation === 'up' ? -step : operation === 'down' ? step : 0
      return aim_station_telescope(station_connection.value, device.id, horizontal, vertical)
    })
    if (result && selected_field_node_tps.value?.id === device.id) {
      const payload = result as { result?: { after_rad?: number[]; parked_downward?: boolean } }
      if (Array.isArray(payload?.result?.after_rad)) tps_control_last_angles.value = payload.result.after_rad
      tps_control_message.value = operation === 'park'
        ? 'Команда парковки выполнена.'
        : operation === 'activate' ? 'Команда активации выполнена.'
          : 'Команда перемещения отправлена; ответ прибора получен.'
    }
  } catch (cause) {
    tps_control_error.value = cause instanceof Error ? cause.message : 'Не удалось управлять тахеометром.'
  } finally {
    tps_control_running.value = false
  }
}

watch(station_connected, () => { void reload_station_tps_devices() })

onMounted(async () => {
  void catalogue.reload()
  void reload_station_tps_devices()
  await Promise.all([connections.reload(), points.reload(), point_statuses.reload(), sensors.reload(), sensor_drivers.reload(), tps_stations.reload(), cycles.reload()])
})
</script>

<template>
  <section>
    <PageHeader
      :title="is_tps ? 'Тахеометры' : 'Датчики'"
    >
      <template #actions>
        <button class="btn btn-primary" type="button" :disabled="is_tps && connections.is_loading.value"
                @click="start_instrument()">
          {{ is_tps ? 'Добавить тахеометр' : 'Добавить датчик' }}
        </button>
        <button v-if="is_tps" class="btn" type="button"
                @click="start_instrument(true)">Добавить вручную · новое подключение</button>
        <button
          class="btn"
          :disabled="connections.is_loading.value"
          @click="connections.reload(); sensors.reload(); tps_stations.reload()"
        >
          Обновить
        </button>
      </template>
    </PageHeader>

    <p v-if="connections.error.value" class="notice notice-error">
      {{ connections.error.value }}
    </p>
    <p v-else-if="sensors.error.value" class="notice notice-error">
      {{ sensors.error.value }}
    </p>
    <p v-else-if="tps_stations.error.value" class="notice notice-error">
      {{ tps_stations.error.value }}
    </p>
    <p v-else-if="sensor_drivers.error.value" class="notice notice-error">
    {{ sensor_drivers.error.value }}
    </p>
    <p v-else-if="saved" class="notice">{{ saved }}</p>


    <div class="layout">
      <div class="tables">
        <DataTable
          v-if="is_tps"
          :columns="tps_columns"
          :rows="tps_rows"
          row_key="id"
          :selected_key="selected_tps_id"
          empty_message="Станций пока нет"
          @select="toggle_tps(Number($event.id))"
        />
        <DataTable
          v-else
          :columns="sensor_columns"
          :rows="sensor_rows"
          row_key="id"
          :selected_key="selected_sensor_id"
          empty_message="Датчиков пока нет"
          @select="edit('sensor', Number($event.id))"
        />
      </div>

      <aside v-if="!is_tps && edited_sensor" ref="device_panel" class="panel sensor-actions" tabindex="-1">
        <details class="device-config-collapse" open>
        <summary>Настройки датчика · {{ edited_sensor.name }}</summary>
        <div class="device-config-content">
        <label class="wide">
          <span class="field-label">Подключение</span>
          <select v-model="sensor_draft.connection">
            <option value="">Выберите подключение</option>
            <option v-for="item in editable_sensor_connections" :key="item.id" :value="String(item.id)">{{ item.name }} · {{ format_connection_label(item.link_mode) }}</option>
          </select>
        </label>
        <div class="actions">
          <button class="btn" @click="open_connection_editor(undefined, selected_sensor_driver?.link_modes)">Новое подключение</button>
          <button class="btn" :disabled="!sensor_draft.connection" @click="open_connection_editor(Number(sensor_draft.connection), selected_sensor_driver?.link_modes)">Настроить подключение</button>
        </div>
        <SensorTypePicker v-model="sensor_draft.driver_key" :drivers="sensor_drivers.data.value" @update:model-value="update_sensor_driver" />
        <label v-if="selected_sensor_driver?.observations.length" class="wide"><span class="field-label">Измеряемая величина</span><select v-model="sensor_draft.observation"><option v-for="observation in selected_sensor_driver.observations" :key="observation" :value="observation">{{ format_channel_label(observation) }}</option></select></label>
        <SensorPollingFields v-model="polling" :error="polling_error" />
        <p v-if="sensor_config_error" class="notice notice-error">{{ sensor_config_error }}</p>
        <p v-if="sensor_test_message" class="notice">{{ sensor_test_message }}</p>
        <div class="actions"><button class="btn" @click="sensor_position_point = sensor_draft.point; is_position_config_open = true">Настроить положение</button></div>
        <dl class="sensor-reading-plan">
          <dt>Показания</dt>
          <dd v-if="Object.keys(expected_sensor_readings).length">
            {{ Object.entries(expected_sensor_readings).map(([name, unit]) => [format_channel_label(name), unit].filter(Boolean).join(' · ')).join(', ') }}
          </dd>
          <dd v-else>Определяются при чтении датчика</dd>
        </dl>
        <dl class="sensor-reading-plan">
          <dt>Сохраняется в цикле</dt>
          <dd>{{ channel_keys.map(format_channel_label).join(', ') || 'Показания ещё не настроены' }}</dd>
        </dl>
        <dl v-if="last_reading" class="channel-readings">
          <div v-for="(value, name) in last_reading" :key="name"><dt>{{ format_channel_label(String(name)) }}</dt><dd class="numeric">{{ value }}</dd></div>
        </dl>
        <p v-if="channels_message" class="notice">{{ channels_message }}</p>
        <div class="actions"><button class="btn" :disabled="is_instrument_action_running" @click="read_channels">Снять показания</button><button v-if="last_reading" class="btn" @click="save_channels">Сохранять эти показания</button></div>
        <div v-if="edited_sensor_state" class="actions"><button class="btn" @click="toggle_sensor">{{ edited_sensor_state.enabled ? 'Выключить' : 'Включить' }}</button><span class="hint">{{ edited_sensor_state.enabled ? 'Опрос включён' : 'Опрос выключен' }}</span></div>
        <p v-if="catalogue_error" class="notice notice-error">{{ catalogue_error }}</p>
        <SensorReadings :key="edited_sensor.id" :sensor_id="edited_sensor.id" />
        <div class="actions"><button class="btn" :disabled="is_instrument_action_running || is_saving_sensor" @click="test_edited_sensor">Проверить связь</button><button class="btn btn-primary" :disabled="is_saving_sensor" @click="save_sensor_configuration">Сохранить</button><button class="btn" @click="close_editor">Отмена</button></div>
        </div>
        </details>
      </aside>
      <aside v-if="is_tps && selected_tps" ref="device_panel" class="panel station-actions" tabindex="-1">
        <details class="device-config-collapse" open>
        <summary>Настройки тахеометра · {{ selected_tps.setup_pnt.name }}</summary>
        <div class="device-config-content">
        <dl class="station-context">
          <dt>Подключение</dt>
          <dd>{{ connection_names.get(selected_tps.connection) ?? '—' }}</dd>
          <dt>Ориентирование</dt>
          <dd>{{ selected_tps.zerodir == null ? 'Требуется' : 'Выполнено' }}</dd>
        </dl>
        <section v-if="station_connected" class="tps-remote-control" aria-labelledby="tps-remote-title">
          <h3 id="tps-remote-title">Управление тахеометром</h3>
          <label class="wide">
            <span class="field-label">Прибор Field_Node</span>
            <select v-model="station_tps_device_id" :disabled="tps_control_running">
              <option value="">Выберите тахеометр</option>
              <option v-for="device in field_node_tps_devices" :key="device.id" :value="device.id">
                {{ device.name }} · {{ device.id }}
              </option>
            </select>
          </label>
          <label>
            <span class="field-label">Шаг поворота</span>
            <select v-model="tps_control_step" :disabled="tps_control_running">
              <option value="0.1">0,1°</option>
              <option value="1">1°</option>
              <option value="5">5°</option>
            </select>
          </label>
          <div class="tps-remote-pad" aria-label="Пошаговое управление направлением">
            <span></span>
            <button class="btn" type="button" :disabled="!selected_field_node_tps || tps_control_running" aria-label="Наклон вверх" @click="run_tps_control('up')">▲</button>
            <span></span>
            <button class="btn" type="button" :disabled="!selected_field_node_tps || tps_control_running" aria-label="Поворот влево" @click="run_tps_control('left')">◀</button>
            <span class="tps-remote-center">ПУЛЬТ</span>
            <button class="btn" type="button" :disabled="!selected_field_node_tps || tps_control_running" aria-label="Поворот вправо" @click="run_tps_control('right')">▶</button>
            <span></span>
            <button class="btn" type="button" :disabled="!selected_field_node_tps || tps_control_running" aria-label="Наклон вниз" @click="run_tps_control('down')">▼</button>
            <span></span>
          </div>
          <div class="actions">
            <button class="btn" type="button" :disabled="!selected_field_node_tps || tps_control_running" @click="run_tps_control('activate')">Активировать</button>
            <button class="btn btn-danger" type="button" :disabled="!selected_field_node_tps || tps_control_running" @click="run_tps_control('park')">Парковка</button>
          </div>
          <p v-if="tps_control_running" class="hint" role="status">Ожидание ответа тахеометра…</p>
          <p v-if="tps_control_message" class="notice" role="status">{{ tps_control_message }}</p>
          <p v-if="tps_control_error" class="notice notice-error" role="alert">{{ tps_control_error }}</p>
          <dl v-if="tps_control_last_angles" class="channel-readings">
            <div><dt>Hz, рад</dt><dd class="numeric">{{ tps_control_last_angles[0].toFixed(6) }}</dd></div>
            <div><dt>V, рад</dt><dd class="numeric">{{ tps_control_last_angles[1].toFixed(6) }}</dd></div>
          </dl>
          <p v-if="!field_node_tps_devices.length" class="hint">В Field_Node не найдено включённых тахеометров.</p>
        </section>
        <div class="actions station-setup">
          <button class="btn" :disabled="!selected_tps_connection || is_instrument_action_running"
                  @click="open_connection_editor(selected_tps.connection)">Настроить подключение</button>
          <button class="btn" :disabled="is_instrument_action_running" @click="open_station_position">Настроить положение</button>
          <button class="btn btn-primary" :disabled="is_instrument_action_running" @click="open_orientation">Ориентировать</button>
          <button class="btn" :disabled="is_instrument_action_running" @click="show_instrument_info">Сведения</button>
        </div>
        <details class="tps-diagnostics" :key="selected_tps.id">
          <summary>Проверка тахеометра</summary>
          <div class="diagnostic-actions">
            <button class="btn" :disabled="is_instrument_action_running" @click="run_tps_connection_action('test')">Тест Beep</button>
            <button class="btn" :disabled="is_instrument_action_running" @click="check_tps_motion">Рабочий тест</button>
          </div>
          <dl v-if="tps_motion_result" class="channel-readings" aria-live="polite">
            <div><dt>Hz, рад</dt><dd class="numeric">{{ tps_motion_result.hz_dir.toFixed(6) }}</dd></div>
            <div><dt>V, рад</dt><dd class="numeric">{{ tps_motion_result.v_dir.toFixed(6) }}</dd></div>
            <div v-if="tps_motion_result.s_dist > 0"><dt>SD, м</dt><dd class="numeric">{{ tps_motion_result.s_dist.toFixed(4) }}</dd></div>
          </dl>
        </details>
        <details class="tps-diagnostics">
          <summary>Обслуживание</summary>
          <div class="actions">
            <button class="btn" :disabled="!selected_tps_connection || is_saving_calculation_settings || is_instrument_action_running" @click="open_calculation_settings">Поправки расчёта</button>
            <button class="btn" :disabled="is_instrument_action_running" @click="run_tps_connection_action('disconnect')">Закрыть сеанс связи</button>
          </div>
        </details>
        <p v-if="tps_connection_message" role="status" class="hint">{{ tps_connection_message }}</p>
        <p v-if="catalogue_error" class="notice notice-error">{{ catalogue_error }}</p>
        <div class="actions"><button class="btn" @click="selected_tps_id = null">Закрыть</button></div>
        </div>
        </details>
      </aside>
    </div>
    <div v-if="instrument_info" class="overlay" role="presentation" @click.self="instrument_info = null"><section class="dialog panel" role="dialog" aria-modal="true" aria-labelledby="info-title"><h2 id="info-title">Сведения о приборе</h2><p v-if="!instrument_info.ok" class="notice notice-error">Часть сведений не удалось прочитать.</p><table class="info-table"><tbody><tr v-for="field in instrument_info.fields.filter((item) => item.name !== 'Status LOC8')" :key="field.name"><th scope="row">{{ format_instrument_field_label(field.name) }}</th><td :class="{ muted: !field.verified }">{{ field.verified ? field.value : 'Нет данных' }}</td></tr></tbody></table><div class="actions"><button class="btn" @click="instrument_info = null">Закрыть</button></div></section></div>
    <slot v-if="is_tps" :assigned="tps_stations.data.value.map((station) => station.connection)" />

    <div v-if="is_instrument_choice_open" v-show="!is_connection_editor_open" class="overlay" role="presentation"
         @click.self="dismiss_new_instrument" @keydown.esc.stop="dismiss_new_instrument">
      <section class="dialog panel instrument-dialog" role="dialog" aria-modal="true"
               :aria-label="is_tps ? 'Новая станция' : 'Новый датчик'">
        <TpsCreateEditor v-if="is_tps" ref="new_station_editor" :connections="available_connections_for_tps" :points="free_points"
                         :cycles="cycles.data.value" :new_connection_id="new_connection_id"
                         @saved="handle_tps_saved" @cancelled="is_instrument_choice_open = false" />
        <SensorEditor v-else ref="new_sensor_editor" :sensor="null" :points="points.data.value" :connections="available_connections_for_sensor"
                      :drivers="sensor_drivers.data.value" has_inline_connection
                      @saved="handle_new_sensor_saved" @cancelled="is_instrument_choice_open = false" />
      </section>
    </div>

    <div v-if="is_connection_editor_open" class="overlay" role="presentation"
         @click.self="dismiss_connection_editor" @keydown.esc.stop="dismiss_connection_editor">
      <section class="dialog panel instrument-dialog" role="dialog" aria-modal="true" aria-label="Настройки подключения">
        <ConnectionEditor ref="link_editor" :connection="connection_to_edit" :kind="kind" :link_modes="connection_link_modes" :driver="is_tps ? null : selected_sensor_driver"
                          @saved="handle_connection_saved" @cancelled="cancel_connection_editor" />
      </section>
    </div>

    <div v-if="is_position_config_open && edited_sensor" class="overlay" role="presentation" @click.self="is_position_config_open = false" @keydown.esc.stop="is_position_config_open = false"><section class="dialog panel position-dialog" role="dialog" aria-modal="true"><h2>Положение датчика</h2><label><span class="field-label">Пункт</span><select v-model="sensor_position_point"><option v-for="point in points.data.value" :key="point.id" :value="String(point.id)">{{ point.name }}</option></select></label><div class="actions"><button class="btn btn-primary" @click="sensor_draft.point = sensor_position_point; is_position_config_open = false">Применить</button><button class="btn" @click="is_position_config_open = false">Отмена</button></div></section></div>
    <div v-if="is_tps_position_config_open && selected_tps" class="overlay" role="presentation" @click.self="!is_saving_station && (is_tps_position_config_open = false)" @keydown.esc.stop="!is_saving_station && (is_tps_position_config_open = false)">
      <section class="dialog panel position-dialog" role="dialog" aria-modal="true" aria-labelledby="tps-position-title">
        <h2 id="tps-position-title">Положение тахеометра</h2>
        <label>
          <span class="field-label">Пункт стояния</span>
          <select v-model="station_draft.point" :disabled="is_saving_station">
            <option v-if="!points.data.value.some((point) => point.id === selected_tps?.pts_id)" :value="String(selected_tps.pts_id)">{{ selected_tps.setup_pnt.name }}</option>
            <option v-for="point in points.data.value" :key="point.id" :value="String(point.id)">{{ point.name }}</option>
          </select>
        </label>
        <label>
          <span class="field-label">Высота прибора, м</span>
          <input v-model="station_draft.hi" class="numeric short-control" inputmode="decimal" :disabled="is_saving_station" />
        </label>
        <p v-if="station_position_error" class="notice notice-error" role="alert">{{ station_position_error }}</p>
        <div class="actions">
          <button class="btn btn-primary" :disabled="is_saving_station" @click="save_station">{{ is_saving_station ? 'Сохраняем…' : 'Сохранить положение' }}</button>
          <button class="btn" :disabled="is_saving_station" @click="is_tps_position_config_open = false">Отмена</button>
        </div>
      </section>
    </div>

    <div v-if="is_calculation_settings_open && selected_tps_connection" class="overlay" role="presentation" @click.self="!is_saving_calculation_settings && (is_calculation_settings_open = false)" @keydown.esc.stop="!is_saving_calculation_settings && (is_calculation_settings_open = false)">
      <section class="dialog panel calculation-dialog" role="dialog" aria-modal="true" aria-labelledby="calculation-settings-title">
        <h2 id="calculation-settings-title">Поправки расчёта</h2>
        <p class="hint">Для подключения «{{ selected_tps_connection.name }}». Эти настройки сохраняются в подключении и используются Web при расчёте координат.</p>
        <div class="form-grid">
          <label class="compact">
            <span class="field-label">Атмосферная поправка в Web</span>
            <select v-model="calculation_settings_draft.atmospheric" name="edm_atmospheric">
              <option value="true">Включена</option>
              <option value="false">Выключена</option>
              <option v-if="calculation_settings_draft.atmospheric === ''" value="">Некорректно — выберите значение</option>
            </select>
          </label>
            <label><span class="field-label">Температура, °C</span><input v-model="calculation_settings_draft.temperature" name="edm_temperature" class="numeric short-control" inputmode="decimal" /></label>
            <label><span class="field-label">Давление, hPa</span><input v-model="calculation_settings_draft.pressure" name="edm_pressure" class="numeric short-control" inputmode="decimal" /></label>
            <label><span class="field-label">Влажность, %</span><input v-model="calculation_settings_draft.humidity" name="edm_humidity" class="numeric short-control" inputmode="decimal" /></label>
          <label class="compact">
            <span class="field-label">Редукция расстояния к уровню моря</span>
            <select v-model="calculation_settings_draft.seaLevel" name="edm_sea_level">
              <option value="true">Включена</option>
              <option value="false">Выключена</option>
              <option v-if="calculation_settings_draft.seaLevel === ''" value="">Некорректно — выберите значение</option>
            </select>
          </label>
          <label><span class="field-label">Высота над уровнем моря, м</span><input v-model="calculation_settings_draft.sensor_height" name="sensor_height" class="numeric short-control" inputmode="decimal" :disabled="calculation_settings_draft.seaLevel !== 'true' || is_saving_calculation_settings" /></label>
          <label class="compact">
            <span class="field-label">Поправка за рефракцию</span>
            <select v-model="calculation_settings_draft.refraction" name="refraction_enabled">
              <option value="true">Включена</option>
              <option value="false">Выключена</option>
              <option v-if="calculation_settings_draft.refraction === ''" value="">Некорректно — выберите значение</option>
            </select>
          </label>
          <label><span class="field-label">Коэффициент рефракции k</span><input v-model="calculation_settings_draft.refraction_k" name="refraction_k" class="numeric short-control" inputmode="decimal" :disabled="calculation_settings_draft.refraction !== 'true' || is_saving_calculation_settings" /></label>
        </div>
        <p class="hint">Атмосферу и редукцию выполняет Web: аналогичные поправки на тахеометре отключите, чтобы не применять их дважды. Константа призмы задаётся на приборе и в Web не добавляется.</p>
        <p v-if="calculation_settings_error" class="notice notice-error" role="alert">{{ calculation_settings_error }}</p>
        <div class="actions">
          <button class="btn btn-primary" :disabled="is_saving_calculation_settings" @click="save_calculation_settings">{{ is_saving_calculation_settings ? 'Сохраняем…' : 'Сохранить поправки' }}</button>
          <button class="btn" :disabled="is_saving_calculation_settings" @click="is_calculation_settings_open = false">Отмена</button>
        </div>
      </section>
    </div>

    <div v-if="is_orientation_open" class="overlay" role="presentation" @click.self="!is_instrument_action_running && !is_saving_station && cancel_orientation()" @keydown.esc.stop="!is_instrument_action_running && !is_saving_station && cancel_orientation()">
      <section class="dialog panel instrument-dialog" role="dialog" aria-modal="true" aria-labelledby="orientation-title">
        <h2 id="orientation-title">Ориентирование тахеометра</h2>
        <label><span class="field-label">Способ ориентирования</span><select v-model="orientation_type" :disabled="is_instrument_action_running || is_saving_station" @change="reset_orientation"><option value="azimuth">По дирекционному углу</option><option value="free_station">Свободная станция</option><option value="backsight">По известной станции и заднему пункту</option></select></label>
        <template v-if="orientation_type === 'azimuth'">
          <label>
            <span class="field-label">Дирекционный угол</span>
            <input v-model="azimuth" placeholder="12 34 56,7" class="numeric"
                   aria-describedby="azimuth-format" :disabled="is_instrument_action_running || is_saving_station"
                   @input="calculated_azimuth = null; orientation_error = ''" />
            <small id="azimuth-format" class="hint">Градусы, минуты и секунды через пробел.</small>
          </label>
          <p v-if="orientation_error" class="notice notice-error">{{ orientation_error }}</p>
          <p v-if="calculated_azimuth !== null" class="hint">{{ calculated_azimuth.toFixed(10) }} рад</p>
          <p v-if="orientation_result" class="hint">{{ orientation_result }}</p>
          <div class="actions"><button class="btn" :class="{ 'btn-primary': calculated_azimuth === null }" :disabled="is_instrument_action_running || is_saving_station" @click="calculate_azimuth">Измерить</button><button class="btn" :class="{ 'btn-primary': calculated_azimuth !== null }" :disabled="calculated_azimuth === null || is_instrument_action_running || is_saving_station" @click="apply_azimuth">Применить</button><button class="btn" :disabled="is_instrument_action_running || is_saving_station" @click="cancel_orientation">Отмена</button></div>
        </template>
        <template v-else-if="orientation_type === 'backsight'">
          <label><span class="field-label">Задний пункт</span><select v-model="candidate_point_id" :disabled="is_instrument_action_running || is_saving_station" @change="backsight_preview = null; orientation_result = ''"><option :value="null">Выберите опорный пункт</option><option v-for="point in orientation_points" :key="point.id" :value="point.id">{{ point.name }}</option></select></label>
          <p class="hint">Перед измерением наведите тахеометр на задний пункт.</p>
          <dl v-if="backsight_preview">
            <dt>Нуль направления</dt><dd>{{ backsight_preview.zerodir_rad.toFixed(10) }} рад</dd>
            <dt>Невязка по расстоянию</dt><dd>{{ backsight_preview.residual_plan_m.toFixed(3) }} м</dd>
            <dt>Невязка по вертикальному углу</dt><dd>{{ backsight_preview.residual_v_rad.toFixed(8) }} рад</dd>
          </dl>
          <p v-if="orientation_error" class="notice notice-error">{{ orientation_error }}</p>
          <div class="actions">
            <button class="btn" :class="{ 'btn-primary': !backsight_preview }" :disabled="candidate_point_id === null || is_instrument_action_running || is_saving_station" @click="measure_orientation">Измерить</button>
            <button class="btn" :class="{ 'btn-primary': !!backsight_preview }" :disabled="!backsight_preview || is_instrument_action_running || is_saving_station" @click="apply_azimuth">Применить</button>
            <button class="btn" :disabled="is_instrument_action_running || is_saving_station" @click="cancel_orientation">Отмена</button>
          </div>
        </template>
        <template v-else>
          <div class="listboxes"><label><span class="field-label">Доступные опорные пункты</span><select v-model="candidate_point_id" size="8"><option v-for="point in orientation_points.filter((point) => !learned_point_ids.includes(point.id))" :key="point.id" :value="point.id">{{ point.name }}</option></select></label><div class="learn"><button class="btn btn-primary" :disabled="candidate_point_id === null || is_instrument_action_running" @click="measure_orientation">Измерить</button><button class="btn" :disabled="learned_point_to_forget === null" @click="forget_point">Убрать наблюдение</button></div><label><span class="field-label">Измеренные опорные пункты</span><select v-model="learned_point_to_forget" size="8"><option v-for="point in orientation_points.filter((point) => learned_point_ids.includes(point.id))" :key="point.id" :value="point.id">{{ point.name }}</option></select></label></div>
          <div v-if="orientation_type === 'free_station' && orientation_preprocessing" class="orientation-result"><h3>Предварительное положение станции</h3><table><thead><tr><th>N, м</th><th>E, м</th><th>H, м</th><th>Состояние</th></tr></thead><tbody><tr class="numeric"><td>{{ orientation_preprocessing.northing.toFixed(2) }}</td><td>{{ orientation_preprocessing.easting.toFixed(2) }}</td><td>{{ orientation_preprocessing.height.toFixed(2) }}</td><td>{{ orientation_preprocessing.ambiguous_geometry ? 'Неоднозначное решение' : 'Рассчитано' }}</td></tr></tbody></table><p v-if="orientation_preprocessing.note" class="hint">Проверьте положение станции и взаимное расположение опорных пунктов.</p></div>
          <div v-if="orientation_type === 'free_station' && orientation_calculation" class="orientation-result"><h3>Вычисленная станция</h3><table><thead><tr><th>N, м</th><th>E, м</th><th>H, м</th><th>Hz₀, рад</th></tr></thead><tbody><tr class="numeric"><td>{{ orientation_calculation.setup.northing.toFixed(4) }}</td><td>{{ orientation_calculation.setup.easting.toFixed(4) }}</td><td>{{ orientation_calculation.setup.height.toFixed(4) }}</td><td>{{ orientation_calculation.setup.zerodir?.toFixed(10) ?? '—' }}</td></tr></tbody></table><h3>Точность станции, м</h3><table><thead><tr><th>σN, м</th><th>σE, м</th><th>σH, м</th><th>σ₀</th></tr></thead><tbody><tr class="numeric"><td>{{ station_standard_deviations[0]?.toFixed(4) ?? '—' }}</td><td>{{ station_standard_deviations[1]?.toFixed(4) ?? '—' }}</td><td>{{ station_standard_deviations[2]?.toFixed(4) ?? '—' }}</td><td>{{ orientation_calculation.sigma0.toFixed(6) }}</td></tr></tbody></table><h3>Невязки измерений</h3><table><thead><tr><th>Пункт</th><th>По горизонтали, рад</th><th>По вертикали, рад</th><th>По расстоянию, м</th></tr></thead><tbody><tr v-for="residual in orientation_residual_rows" :key="residual.point_id"><td>{{ residual.point_name }}</td><td class="numeric">{{ residual.v_hz_rad.toFixed(8) }}</td><td class="numeric">{{ residual.v_v_rad.toFixed(8) }}</td><td class="numeric">{{ residual.v_dist_m.toFixed(5) }}</td></tr></tbody></table><p v-if="orientation_calculation.warnings.length" class="hint">Проверьте невязки перед сохранением.</p></div>
        </template>
        <p v-if="orientation_type !== 'azimuth' && orientation_result" class="hint">{{ orientation_result }}</p>
        <div v-if="orientation_type === 'free_station'" class="actions">
          <button class="btn" :class="{ 'btn-primary': !orientation_preprocessing }" :disabled="is_instrument_action_running || is_saving_station || orientation_measurements.length < 2" @click="calculate_orientation">Предварительный расчёт</button>
          <button class="btn" :class="{ 'btn-primary': orientation_preprocessing && !orientation_calculation }" :disabled="orientation_preprocessing === null || is_instrument_action_running || is_saving_station" @click="adjust_orientation">Уравнять</button>
          <button class="btn" :class="{ 'btn-primary': orientation_calculation }" :disabled="orientation_calculation === null || is_instrument_action_running || is_saving_station" @click="apply_orientation">Применить</button>
          <button class="btn" :disabled="is_instrument_action_running || is_saving_station" @click="cancel_orientation">Отмена</button>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.device-config-collapse > summary { cursor:pointer; font-weight:700; padding:4px 0 12px; margin-bottom:12px; border-bottom:1px solid var(--border); }
.device-config-content { display:grid; gap:12px; min-width:0; }

.status {
  margin-bottom: 16px;
  padding: 14px 16px;
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

/* The editor column exists only while an editor is open, and only on wide screens;
   phones and tablets get the editor as a sheet. */
@media (min-width: 1025px) {
  .layout:has(> aside) {
    grid-template-columns: minmax(0, 1fr) 320px;
  }
}

.sensor-reading-plan { margin: 12px 0; }
.sensor-reading-plan dt { color: var(--text-secondary); font-size: 12px; }
.sensor-reading-plan dd { margin: 2px 0 8px; }
.channel-readings { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(120px, 100%), 1fr)); gap: 8px; }
.channel-readings div { padding: 8px; background: var(--surface-alt); overflow-wrap: anywhere; }
.channel-readings dd { margin: 2px 0 0; }
.tables {
  min-width: 0;
  display: grid;
  gap: 8px;
}

h2 {
  margin-bottom: 8px;
  font-size: 14px;
}

.tables h2:not(:first-child) {
  margin-top: 8px;
}

.hint {
  margin: 10px 0 0;
  color: var(--text-secondary);
  font-size: 12px;
}

.station-actions { padding: 12px; }
.tps-remote-control { margin: 14px 0; padding: 12px; border: 1px solid var(--border); border-radius: 12px; display: grid; gap: 10px; }
.tps-remote-control h3 { margin: 0; font-size: 15px; }
.tps-remote-control select { width: 100%; }
.tps-remote-pad { display: grid; grid-template-columns: repeat(3, minmax(48px, 1fr)); gap: 8px; max-width: 260px; margin: 0 auto; align-items: center; }
.tps-remote-pad .btn { min-height: 52px; font-size: 20px; touch-action: manipulation; }
.tps-remote-center { text-align: center; font-size: 10px; font-weight: 700; color: var(--text-secondary); letter-spacing: .08em; }
.tps-remote-control .btn-danger { background: var(--danger, #a83232); color: white; }
.station-context { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px; margin: 0; }
.station-context dt { color: var(--text-secondary); }
.station-context dd { margin: 0; }
.station-actions .station-setup { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(126px, 100%), 1fr)); gap: var(--control-gap); align-items: stretch; }
.station-setup .btn { width: 100%; }
.station-actions, .sensor-actions { min-width: 0; scroll-margin-top: 85px; overflow-wrap: anywhere; }
.tps-diagnostics { margin-top: 8px; }
.tps-diagnostics summary { padding: 10px 8px; cursor: pointer; font-weight: 600; }
.diagnostic-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(110px, 100%), 1fr)); gap: 8px; }
.diagnostic-actions .btn { min-height: var(--touch-target); white-space: normal; }
.sensor-actions { padding: 14px 16px; }.position-dialog { width: min(420px, 100%); }.position-dialog select { width: 100%; }
.calculation-dialog { width: min(520px, 100%); max-height: min(85vh, 760px); overflow-y: auto; }
.instrument-dialog { width: min(720px, 100%); }.instrument-dialog > label { display: block; margin-bottom: 12px; }.instrument-dialog > label select { width: 100%; }
.listboxes { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 12px; margin-top: 14px; align-items: center; }
.listboxes select { width: 100%; }
.learn { display: flex; flex-direction: column; gap: 8px; padding-top: 20px; }
.orientation-result { max-width: 100%; margin-top: 16px; overflow-x: auto; overscroll-behavior-inline: contain; -webkit-overflow-scrolling: touch; }
.orientation-result h3 { margin: 14px 0 6px; font-size: 13px; }
.orientation-result table { width: 100%; border-collapse: collapse; }
.orientation-result th, .orientation-result td { padding: 5px 7px; border: 1px solid var(--border); text-align: left; font-size: 12px; overflow-wrap: anywhere; }
.orientation-result th { background:#dce9f2; color:#20394f; border-bottom:2px solid #b7cbdc; font-weight:750; }.orientation-result .numeric { text-align: right; }

@media (max-width: 820px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .listboxes {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }

  .listboxes select {
    min-height: 112px;
  }

  .learn {
    flex-direction: row;
    padding-top: 0;
  }

  .learn .btn {
    flex: 1;
    min-height: 42px;
  }

  .station-actions .actions,
  .sensor-actions .actions {
    flex-wrap: wrap;
  }
}
.info-table { width: 100%; border-collapse: collapse; margin-top: 8px; }
.info-table th { text-align: left; font-weight: 500; padding: 4px 12px 4px 0; vertical-align: top; }
.info-table td { padding: 4px 0; word-break: break-word; }
.info-table .muted { opacity: .6; }
</style>
