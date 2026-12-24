export type StationConfigSection = 'station' | 'connection' | 'wifi' | 'devices' | 'points' | 'setups' | 'cycles'

export type KolidaCommand =
  | { action: 'kolida_step'; direction: 'left' | 'right' | 'up' | 'down'; step_deg: number }
  | { action: 'kolida_atr' | 'kolida_distance' | 'kolida_park' | 'kolida_stop' }

export type StationCommandAction =
  | KolidaCommand['action'] | 'reset_pending' | 'cancel_all_commands' | 'check_after_restart'
  | 'status' | 'system_info' | 'devices' | 'cycles' | 'connection' | 'queue' | 'logs' | 'get_config'
  | 'get_config_section' | 'get_config_schema' | 'get_config_references' | 'get_device_config' | 'recent_data'
  | 'patch_config' | 'update_config_section' | 'update_device_config' | 'add_config_entry'
  | 'delete_measurements' | 'clear_logs' | 'delete_config_entry' | 'reset_config'

export type StationConnection = {
  base_url: string
  api_base_url?: string
  token: string
}

export type StationDiscovery = {
  station_id?: string
  station_name?: string
  api_base_url: string
  api_version?: string
  capabilities?: string[]
}

export type DiscoveredStation = {
  service_name: string
  host: string
  port: number
  base_url: string
  station_id?: string
  station_name?: string
  api_version?: string
  api_available?: boolean
}

export type StationCycleSchedule = {
  enabled: boolean
  start_time?: string
  end_time?: string
  start_date?: string
  end_date?: string
}

export type StationCycle = {
  id: string
  name: string
  cycle_type: 'leica' | 'sensors'
  enabled: boolean
  interval_seconds?: number
  device_id?: string
  setup_id?: string
  face_mode?: string
  point_ids?: string[]
  /** Sensor setup IDs (equal to their owning sensor device IDs). */
  sensor_ids?: string[]
  sensor_id?: string
  schedule?: StationCycleSchedule
}

export type StationDevice = {
  id: string
  kind: string
  name: string
  enabled: boolean
  driver?: string
  /** Device options include setup_id; Field_Node keeps it equal to id. */
  options?: Record<string, unknown>
}


export type StationDeviceConfigResult = {
  updated: boolean
  created?: boolean
  device_id: string
  setup_id: string
  setup_created?: boolean
  enabled: boolean
}

export type StationPoint = Record<string, unknown> & {
  id: string
  name?: string
}

export type StationSetup = Record<string, unknown> & {
  id: string
  name?: string
}

export type StationDetectedDevice = {
  device_id: string
  port?: string
  baud?: number
  registered?: boolean
  already_registered?: boolean
}

export type StationDeviceDiscovery = {
  started: boolean
  interval_seconds: number
  known_ports: string[]
  detected: StationDetectedDevice[]
  last_scan: string | null
}

export type StationRecord = Record<string, unknown> & {
  event_id?: string
  kind?: string
  ok?: boolean
  recorded_at?: string
  observed_at?: string
  cycle_type?: string
  point_name?: string
  point_id?: string
  sensor_name?: string
  sensor_id?: string
}

export type StationCycleRunSummary = {
  ok: boolean
  status: string
  measurement_records_count?: number
  successful_measurements_count?: number
  failed_measurements_count: number
}

export type StationCycleRunResult = {
  cycle_id: string
  cycle_type: 'leica' | 'sensors'
  cycle_run_id: string
  summary: StationCycleRunSummary
}

export type StationCycleRunResponse = {
  ok: true
  result: StationCycleRunResult
}

export type StationRecentData = {
  count: number
  records: StationRecord[]
}

export type StationDeviceDriver = {
  key: string
  name: string
  device_kind: 'sensor' | 'tps'
  sensor_type: string
  description: string
  observations: string[]
  link_modes: string[]
  descriptor_available?: boolean
  capabilities?: Record<string, boolean>
  supports_activation?: boolean
  supports_auto_activation?: boolean
  supports_parking?: boolean
  supports_aiming?: boolean
}

export type StationSensorDriver = {
  key: string
  name: string
  sensor_type: string
  description: string
  observations: string[]
  readings: Record<string, Record<string, string>>
  link_modes: string[]
  serial_baud: number | null
  bus_address: number | null
  default_observation: string | null
}

type StationBridgeResponse = {
  status: number
  body: string
}

type StationBridge = {
  request: (
    request_id: string,
    base_url: string,
    token: string,
    method: string,
    path: string,
    body: string,
  ) => void
  discover: (request_id: string) => void
  download: (request_id: string, base_url: string, token: string, path: string) => void
  downloadStatus?: (request_id: string, download_id: number) => void
}

declare global {
  interface Window {
    GeosyncStationBridge?: StationBridge
    __geosyncStationResponse?: (
      request_id: string,
      status: number,
      body: string,
    ) => void
  }
}

const STATION_API_PREFIX = '/api/v1'
const STATION_SESSION_KEY = 'geosync.station_connection'
const pending_requests = new Map<string, {
  resolve: (response: StationBridgeResponse) => void
  reject: (error: Error) => void
  timeout_id: ReturnType<typeof setTimeout>
}>()
let next_request_id = 0

export class StationApiError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(detail)
    this.name = 'StationApiError'
  }
}

export function load_station_connection(): StationConnection {
  let raw_connection: string | null
  try {
    raw_connection = sessionStorage.getItem(STATION_SESSION_KEY)
  } catch {
    return { base_url: '', token: '' }
  }
  if (!raw_connection) return { base_url: '', token: '' }

  let parsed_connection: unknown
  try {
    parsed_connection = JSON.parse(raw_connection)
  } catch {
    throw new Error('Сохранённые параметры станции имеют неверный формат.')
  }
  if (typeof parsed_connection !== 'object' || parsed_connection === null) {
    throw new Error('Сохранённые параметры станции имеют неверный формат.')
  }
  const connection = parsed_connection as Partial<StationConnection>
  const endpoint: StationConnection = {
    base_url: typeof connection.base_url === 'string' ? connection.base_url : '',
    api_base_url: typeof connection.api_base_url === 'string' ? connection.api_base_url : undefined,
    token: '',
  }
  // Migrate legacy session entries that may contain a credential from older
  // builds. The migration deliberately overwrites the value without token.
  try { save_station_connection(endpoint) } catch { /* storage is optional */ }
  return endpoint
}

export function save_station_connection(connection: StationConnection): void {
  // A station address is a convenience; a Bearer token is a credential and
  // must be supplied again for every new connection. Never persist it.
  sessionStorage.setItem(STATION_SESSION_KEY, JSON.stringify({
    base_url: connection.base_url,
    api_base_url: connection.api_base_url,
  }))
}

function _require_bearer_token(connection: StationConnection): void {
  if (typeof connection.token !== 'string' || !connection.token.trim()) {
    throw new Error('Для подключения к станции введите Bearer-токен.');
  }
}

export function clear_station_connection(): void {
  try {
    sessionStorage.removeItem(STATION_SESSION_KEY)
  } catch {
    // The in-memory session can still be cleared when WebView storage is unavailable.
  }
}

function _normalize_base_url(base_url: string): string {
  let parsed_url: URL
  try {
    parsed_url = new URL(base_url.trim())
  } catch {
    throw new Error('Введите адрес станции, например http://192.168.77.1:8766.')
  }
  if (!['http:', 'https:'].includes(parsed_url.protocol)
    || !parsed_url.hostname
    || parsed_url.username
    || parsed_url.password
    || parsed_url.search
    || parsed_url.hash) {
    throw new Error('Укажите HTTP(S)-адрес станции без учётных данных и параметров.')
  }
  const path = parsed_url.pathname.replace(/\/+$/, '')
  if (path.split('/').some((segment) => segment === '.' || segment === '..')) {
    throw new Error('Путь в адресе станции содержит недопустимый сегмент.')
  }
  return `${parsed_url.origin}${path}`
}

function _validate_api_base_url(api_base_url: string, base_url: string): string {
  let parsed_url: URL
  try {
    parsed_url = new URL(api_base_url)
  } catch {
    throw new Error('Станция вернула некорректный api_base_url.')
  }
  const root_url = new URL(base_url)
  const path = parsed_url.pathname.replace(/\/+$/, '')
  if (!['http:', 'https:'].includes(parsed_url.protocol)
    || parsed_url.origin !== root_url.origin
    || parsed_url.username
    || parsed_url.password
    || !path.endsWith(STATION_API_PREFIX)
    || parsed_url.search
    || parsed_url.hash) {
    throw new Error('api_base_url станции не соответствует адресу подключения.')
  }
  return `${parsed_url.origin}${path}`
}

function _is_discovered_station(candidate: unknown): candidate is DiscoveredStation {
  if (typeof candidate !== 'object' || candidate === null) return false
  const station = candidate as Record<string, unknown>
  return typeof station.service_name === 'string'
    && typeof station.host === 'string'
    && typeof station.port === 'number'
    && Number.isInteger(station.port)
    && station.port > 0
    && station.port <= 65535
    && station.base_url === `http://${station.host}:${station.port}`
    && (station.station_id === undefined || typeof station.station_id === 'string')
    && (station.station_name === undefined || typeof station.station_name === 'string')
    && (station.api_version === undefined || typeof station.api_version === 'string')
    && (station.api_available === undefined || typeof station.api_available === 'boolean')
}

function _is_record(candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate)
}

function _is_cycle_run_response(response: unknown): response is StationCycleRunResponse {
  if (typeof response !== 'object' || response === null) return false
  const response_body = response as Record<string, unknown>
  if (response_body.ok !== true
    || typeof response_body.result !== 'object' || response_body.result === null) return false

  const result = response_body.result as Record<string, unknown>
  if (typeof result.summary !== 'object' || result.summary === null) return false
  const summary = result.summary as Record<string, unknown>
  return typeof result.cycle_id === 'string'
    && (result.cycle_type === 'leica' || result.cycle_type === 'sensors')
    && typeof result.cycle_run_id === 'string'
    && typeof summary.ok === 'boolean'
    && typeof summary.status === 'string'
    && typeof summary.failed_measurements_count === 'number'
    && Number.isFinite(summary.failed_measurements_count)
    && summary.failed_measurements_count >= 0
    && (summary.measurement_records_count === undefined
      || (typeof summary.measurement_records_count === 'number'
        && Number.isFinite(summary.measurement_records_count)
        && summary.measurement_records_count >= 0))
    && (summary.successful_measurements_count === undefined
      || (typeof summary.successful_measurements_count === 'number'
        && Number.isFinite(summary.successful_measurements_count)
        && summary.successful_measurements_count >= 0))
}

function _is_station_route(method: string, path: string, body?: unknown): boolean {
  const encoded_id = '(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+'
  if (method === 'GET') {
    const config_section = new RegExp(`^${STATION_API_PREFIX}/config/(station|connection|wifi|devices|points|setups|cycles)$`)
    const recent_data = new RegExp(`^${STATION_API_PREFIX}/data/recent\\?limit=\\d+(?:&kind=(?:[A-Za-z0-9_.-]|%[0-9A-Fa-f]{2})+)?$`)
    return [
      `${STATION_API_PREFIX}/discovery`, `${STATION_API_PREFIX}/status`,
      `${STATION_API_PREFIX}/system`, `${STATION_API_PREFIX}/devices/discovered`,
      `${STATION_API_PREFIX}/sensors/drivers`, `${STATION_API_PREFIX}/devices/drivers`,
      `${STATION_API_PREFIX}/config/schema`,
    ].includes(path) || config_section.test(path)
      || new RegExp(`^${STATION_API_PREFIX}/config/(?:devices|points|cycles|setups)/${encoded_id}/references$`).test(path)
      || new RegExp(`^${STATION_API_PREFIX}/tps/${encoded_id}/face$`).test(path)
      || recent_data.test(path)
  }
  if (method === 'PATCH') {
    return new RegExp(`^${STATION_API_PREFIX}/config/(?:station|connection|wifi|setups)$`).test(path)
      || new RegExp(`^${STATION_API_PREFIX}/config/(?:devices|points|setups|cycles)/${encoded_id}$`).test(path)
  }
  if (method === 'DELETE') {
    return new RegExp(`^${STATION_API_PREFIX}/config/(?:devices|points|cycles|setups)/${encoded_id}$`).test(path)
  }
  if (method === 'POST') {
    return new RegExp(`^${STATION_API_PREFIX}/devices/${encoded_id}/config$`).test(path)
      || new RegExp(`^${STATION_API_PREFIX}/config/(?:cycles|points|setups)$`).test(path)
      || new RegExp(`^${STATION_API_PREFIX}/config/reset/(?:points|cycles|setups|all)$`).test(path)
      || new RegExp(`^${STATION_API_PREFIX}/cycles/${encoded_id}/run$`).test(path)
      || new RegExp(`^${STATION_API_PREFIX}/tps/${encoded_id}/(?:learn|measure|activate|park|aim|face|reset-pending|cancel-all|check-after-restart|unlock-motion)$`).test(path)
      || (path === `${STATION_API_PREFIX}/command` && _is_record(body)
        && _is_allowed_station_command(body))
  }
  return false
}


function _is_allowed_station_command(body: Record<string, unknown>): boolean {
  const read_actions = new Set([
    'status', 'system_info', 'devices', 'cycles', 'connection', 'queue', 'logs', 'get_config',
    'get_config_section', 'get_config_schema', 'get_config_references', 'get_device_config', 'recent_data',
  ])
  if (typeof body.action !== 'string') return false
  if (read_actions.has(body.action)) return _is_record(body.payload ?? {})
  if (!_is_record(body.payload)) return false
  if (body.action === 'reset_pending') {
    return Object.keys(body).length === 2 && Object.keys(body.payload).length === 1
      && typeof body.payload.device_id === 'string' && /^[A-Za-z0-9._~-]{1,128}$/.test(body.payload.device_id)
  }
  if (body.action.startsWith('kolida_')) {
    const { device_id, sequence, direction, step_deg } = body.payload
    if (Object.keys(body).length !== 2 || typeof device_id !== 'string'
      || !/^[A-Za-z0-9._~-]{1,128}$/.test(device_id)
      || typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 1) return false
    const count = Object.keys(body.payload).length
    if (body.action === 'kolida_step') {
      return count === 4 && typeof direction === 'string'
        && ['left', 'right', 'up', 'down'].includes(direction)
        && typeof step_deg === 'number' && step_deg > 0 && step_deg < 360
    }
    return count === 2 && ['kolida_atr', 'kolida_distance', 'kolida_park', 'kolida_stop'].includes(body.action)
  }
  if (body.action === 'delete_measurements' || body.action === 'clear_logs') return Object.keys(body.payload).length === 0
  if (body.action === 'add_config_entry') return ['cycles', 'points', 'setups'].includes(String(body.payload.section))
    && _is_record(body.payload.entry) && Object.keys(body.payload.entry).length > 0
  if (body.action === 'delete_config_entry') return ['devices','points','cycles','setups'].includes(String(body.payload.section))
    && typeof body.payload.item_id === 'string' && /^[A-Za-z0-9._~-]{1,128}$/.test(body.payload.item_id)
  if (body.action === 'reset_config') return ['points','cycles','setups','all'].includes(String(body.payload.section))
  if (body.action === 'patch_config') {
    const section = body.payload.section
    const item_id = body.payload.item_id
    return ['station', 'connection', 'wifi', 'devices', 'points', 'setups', 'cycles'].includes(String(section))
      && _is_record(body.payload.patch) && Object.keys(body.payload.patch).length > 0
      && (['devices', 'points', 'cycles'].includes(String(section))
        ? typeof item_id === 'string' && /^[A-Za-z0-9._~-]{1,128}$/.test(item_id) && item_id !== '.' && item_id !== '..'
        : item_id === undefined || item_id === null || (typeof item_id === 'string' && item_id.length <= 128))
  }
  if (body.action === 'update_config_section') {
    return ['station', 'connection', 'wifi', 'devices', 'points', 'setups', 'cycles'].includes(String(body.payload.section))
      && (Array.isArray(body.payload.value) || _is_record(body.payload.value))
  }
  if (body.action === 'update_device_config') return _is_record(body.payload.device)
  return false
}

function _request_via_bridge(
  base_url: string,
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<StationBridgeResponse> {
  if (!token.trim()) return Promise.reject(new Error('Для подключения к станции введите Bearer-токен.'))
  const bridge = window.GeosyncStationBridge
  if (!bridge) return Promise.reject(new Error('Android-сетевой мост недоступен.'))

  const request_id = `station-${++next_request_id}`
  window.__geosyncStationResponse ??= (response_id, status, response_body) => {
    const pending = pending_requests.get(response_id)
    if (!pending) return
    clearTimeout(pending.timeout_id)
    pending_requests.delete(response_id)
    pending.resolve({ status, body: response_body })
  }

  return new Promise((resolve, reject) => {
    const timeout_id = setTimeout(() => {
      pending_requests.delete(request_id)
      reject(new Error('Истекло время ожидания ответа станции.'))
    }, 660_000)
    pending_requests.set(request_id, { resolve, reject, timeout_id })
    try {
      bridge.request(
        request_id,
        base_url,
        token.trim(),
        method,
        path,
        body === undefined ? '' : JSON.stringify(body),
      )
    } catch (error) {
      clearTimeout(timeout_id)
      pending_requests.delete(request_id)
      reject(error instanceof Error ? error : new Error('Не удалось отправить запрос станции.'))
    }
  })
}

function _discover_via_bridge(): Promise<StationBridgeResponse> {
  const bridge = window.GeosyncStationBridge
  if (!bridge) return Promise.reject(new Error('Автопоиск станций доступен в APK.'))

  const request_id = `station-${++next_request_id}`
  window.__geosyncStationResponse ??= (response_id, status, response_body) => {
    const pending = pending_requests.get(response_id)
    if (!pending) return
    clearTimeout(pending.timeout_id)
    pending_requests.delete(response_id)
    pending.resolve({ status, body: response_body })
  }

  return new Promise((resolve, reject) => {
    const timeout_id = setTimeout(() => {
      pending_requests.delete(request_id)
      reject(new Error('Поиск станций завершился по тайм-ауту.'))
    }, 10_000)
    pending_requests.set(request_id, { resolve, reject, timeout_id })
    try {
      bridge.discover(request_id)
    } catch (error) {
      clearTimeout(timeout_id)
      pending_requests.delete(request_id)
      reject(error instanceof Error ? error : new Error('Не удалось начать поиск станций.'))
    }
  })
}

async function _read_response<T>(status: number, response_body: string, secret = ''): Promise<T> {
  if (status === 0) {
    const safe_body = secret ? response_body.split(secret).join('[REDACTED]') : response_body
    throw new StationApiError(0, safe_body || 'Не удалось связаться со станцией.')
  }
  let payload: unknown
  try {
    payload = response_body ? JSON.parse(response_body) : undefined
  } catch {
    throw new StationApiError(status, 'Станция вернула ответ не в формате JSON.')
  }
  if (status < 200 || status >= 300) {
    if (status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('geosync:station-unauthorized'))
    }
    const detail = typeof payload === 'object' && payload !== null
      && 'detail' in payload && typeof payload.detail === 'string'
      ? payload.detail
      : `Ошибка API станции: HTTP ${status || 'нет соединения'}.`
    const safe_detail = secret ? detail.split(secret).join('[REDACTED]') : detail
    throw new StationApiError(status, translate_station_error(safe_detail))
  }
  return payload as T
}

function translate_station_error(detail: string): string {
  const messages: [RegExp, string][] = [
    [/previous position unverified|Previous KTS-591|KTS-591 recovery|KTS-591 face change recovery/i,
      'Предыдущая команда не подтверждена. Проверьте прибор и нажмите «Сбросить незавершённую команду» в разделе «Ручное управление».'],
    [/KTS-591 off target|Unverified positioning response/i, 'Прибор не подтвердил наведение. Проверьте положение трубы и журнал станции.'],
    [/Circle and zenith angle disagree|KTS-591 circle and face disagree/i, 'Положение круга не соответствует вертикальному углу. Проверьте прибор.'],
    [/KTS-591 invalid or stale|KTS-591 invalid parking angles/i, 'Не удалось получить свежие показания углов. Проверьте связь с прибором.'],
    [/TPS stop unconfirmed|TPS stop required|Pending stop confirmation/i, 'Остановка не подтверждена. Движение заблокировано. Проверьте связь и журнал станции.'],
    [/Unexpected KTS-591 sequence/i, 'Номер команды устарел. Обновите состояние прибора.'],
    [/KTS-591 busy/i, 'Прибор занят. Дождитесь окончания операции.'],
    [/unknown action: (kolida_|reset_pending)/i, 'Станция не поддерживает эту команду. Обновите Field_Node.'],
    [/KTS-591 identity|Check KTS-591/i, 'Проверьте серийный номер, заряд, положение круга и режим призмы.'],
    [/KTS-591 angle check/i, 'Углы не подтверждены. Проверьте устойчивость прибора и компенсатор.'],
    [/ATR target not found|No prism distance|Positioning target not found/i, 'Цель не найдена. Проверьте видимость призмы и направление трубы.'],
    [/parking position unverified|Unverified parking response/i, 'Парковка не подтверждена. Проверьте положение трубы и журнал станции.'],
  ]
  return messages.find(([pattern]) => pattern.test(detail))?.[1] ?? detail
}

export async function station_request<T>(
  connection: StationConnection,
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  _require_bearer_token(connection)
  const root_url = _normalize_base_url(connection.base_url)
  const api_base_url = connection.api_base_url
    ? _validate_api_base_url(connection.api_base_url, root_url)
    : `${root_url}${STATION_API_PREFIX}`
  const method = options.method ?? 'GET'
  if (!_is_station_route(method, path, options.body)) {
    throw new Error('Этот маршрут станции не разрешён клиентом.')
  }
  const api_path = path.slice(STATION_API_PREFIX.length)

  if (window.GeosyncStationBridge) {
    const response = await _request_via_bridge(
      api_base_url,
      connection.token.trim(),
      method,
      api_path,
      options.body,
    )
    return _read_response<T>(response.status, response.body, connection.token.trim())
  }

  const dev_station_target = import.meta.env.DEV && import.meta.env.VITE_DEV_STATION_TARGET
  const use_dev_proxy = Boolean(
    dev_station_target && new URL(api_base_url).origin !== window.location.origin,
  )
  if (!use_dev_proxy && new URL(api_base_url).origin !== window.location.origin) {
    throw new Error(
      'Веб-клиент не может обращаться к станции напрямую из-за CORS. Используйте APK '
      + 'или настройте same-origin proxy.',
    )
  }
  // The Vite proxy removes only `/station-api`. Keep the complete Field_Node
  // route after it so `/station-api/api/v1/status` becomes `/api/v1/status`.
  const request_url = use_dev_proxy ? `/station-api${path}` : `${api_base_url}${api_path}`
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${connection.token.trim()}`,
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(request_url, {
      method,
      ...(method === 'POST' && (api_path.startsWith('/tps/') || api_path.startsWith('/cycles/')
        || (_is_record(options.body) && (options.body.action === 'reset_pending' || String(options.body.action).startsWith('kolida_'))))
        ? { redirect: 'error' as const, cache: 'no-store' as const } : {}),
      ...(method === 'GET' && ['/status', '/config/devices', '/config/points', '/config/setups', '/config/cycles'].includes(api_path)
        ? { cache: 'no-store' as const } : {}),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    // A temporary network failure does not end the user's station session.
    // Keep the authenticated connection in memory so navigation and retrying
    // do not force the user back to device selection.
    throw new Error('Не удалось связаться со станцией. Проверьте адрес и локальную сеть.')
  }
  return _read_response<T>(response.status, await response.text(), connection.token.trim())
}

export async function read_station_device_drivers(connection: StationConnection): Promise<StationDeviceDriver[]> {
  const result = await station_request<unknown>(connection, `${STATION_API_PREFIX}/devices/drivers`)
  if (!Array.isArray(result)) throw new Error('Field_Node вернул некорректный каталог драйверов.')
  return result.map((item): StationDeviceDriver => {
    if (!_is_record(item)
      || typeof item.key !== 'string' || !item.key
      || typeof item.name !== 'string' || !item.name
      || (item.device_kind !== 'sensor' && item.device_kind !== 'tps')
      || typeof item.sensor_type !== 'string'
      || typeof item.description !== 'string'
      || !Array.isArray(item.observations) || !item.observations.every((value) => typeof value === 'string')
      || !Array.isArray(item.link_modes) || !item.link_modes.every((value) => typeof value === 'string')) {
      throw new Error('Field_Node вернул драйвер с некорректным описанием.')
    }
    return {
      key: item.key, name: item.name, device_kind: item.device_kind,
      sensor_type: item.sensor_type, description: item.description,
      observations: item.observations, link_modes: item.link_modes,
      ...(typeof item.descriptor_available === 'boolean'
        ? { descriptor_available: item.descriptor_available } : {}),
      ...(_is_record(item.capabilities)
        ? { capabilities: Object.fromEntries(Object.entries(item.capabilities)
          .filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean')) }
        : {}),
      ...(typeof item.supports_activation === 'boolean' ? { supports_activation: item.supports_activation } : {}),
      ...(typeof item.supports_auto_activation === 'boolean' ? { supports_auto_activation: item.supports_auto_activation } : {}),
      ...(typeof item.supports_parking === 'boolean' ? { supports_parking: item.supports_parking } : {}),
      ...(typeof item.supports_aiming === 'boolean' ? { supports_aiming: item.supports_aiming } : {}),
    }
  })
}

export function read_station_sensor_drivers(connection: StationConnection): Promise<StationSensorDriver[]> {
  return station_request<StationSensorDriver[]>(connection, `${STATION_API_PREFIX}/sensors/drivers`)
}

export function discover_station(connection: StationConnection): Promise<StationDiscovery> {
  return station_request<StationDiscovery>(connection, `${STATION_API_PREFIX}/discovery`)
    .then((result) => {
      const base_url = _normalize_base_url(connection.base_url)
      return {
        ...result,
        api_base_url: _validate_api_base_url(result.api_base_url, base_url),
      }
    })
}

export async function discover_local_stations(): Promise<DiscoveredStation[]> {
  if (!window.GeosyncStationBridge) {
    throw new Error('Автопоиск станций доступен только в Android APK.')
  }
  const response = await _discover_via_bridge()
  const result = await _read_response<unknown>(response.status, response.body)
  if (!Array.isArray(result) || !result.every(_is_discovered_station)) {
    throw new Error('APK вернул некорректный список найденных станций.')
  }
  return result
}

export function read_station_status(connection: StationConnection): Promise<Record<string, unknown>> {
  return station_request<Record<string, unknown>>(connection, `${STATION_API_PREFIX}/status`)
}

export function read_station_system(connection: StationConnection): Promise<Record<string, unknown>> {
  return station_request<Record<string, unknown>>(connection, `${STATION_API_PREFIX}/system`)
}

async function _read_catalog_records(
  connection: StationConnection,
  path: string,
  label: string,
): Promise<Record<string, unknown>[]> {
  const result = await station_request<unknown>(connection, path)
  if (!Array.isArray(result) || !result.every(_is_record)) {
    throw new Error(`Узел вернул некорректный список: ${label}.`)
  }
  return result
}

export async function read_station_devices(connection: StationConnection): Promise<StationDevice[]> {
  const records = await _read_catalog_records(
    connection,
    `${STATION_API_PREFIX}/config/devices`,
    'оборудование',
  )
  return records.map((record): StationDevice => {
    if (typeof record.id !== 'string'
      || typeof record.kind !== 'string'
      || typeof record.name !== 'string'
      || typeof record.enabled !== 'boolean'
      || (record.driver !== undefined && typeof record.driver !== 'string')) {
      throw new Error('Узел вернул устройство, не соответствующее контракту API.')
    }
    const options = Object.fromEntries(
      Object.entries(_is_record(record.options) ? record.options : {}).filter(([key, value]) =>
        (['protocol_profile', 'kolida_serial', 'setup_id', 'model', 'instrument_model'].includes(key)
          && typeof value === 'string') || (key === 'auto_activate' && typeof value === 'boolean')),
    )
    return {
      id: record.id,
      kind: record.kind,
      name: record.name,
      enabled: record.enabled,
      ...(Object.keys(options).length ? { options } : {}),
      ...(typeof record.driver === 'string' ? { driver: record.driver } : {}),
    }
  })
}

export function is_kolida_device(device: Record<string, unknown>): boolean {
  const options = _is_record(device.options) ? device.options : {}
  const profile = String(options.protocol_profile ?? '').toLowerCase().replaceAll('-', '_')
  return device.driver === 'kolida_kts591' || ['kolida_kts591', 'kts591'].includes(profile)
    || [device.name, device.model, options.model, options.instrument_model].some(
      (value) => /kts[-_ ]?591/i.test(String(value ?? '')),
    )
}

/**
 * Pick a safe default for TPS controls. Never silently target the first COM
 * device when several instruments are configured: prefer a unique KTS-591,
 * otherwise auto-select only when there is exactly one enabled TPS.
 */
export function choose_default_tps_device(
  devices: StationDevice[],
  current_id = '',
): string {
  const enabled = devices.filter((device) => device.enabled
    && ['tps', 'total_station', 'leica', 'kolida'].includes(String(device.kind).toLowerCase()))
  if (current_id && enabled.some((device) => device.id === current_id)) return current_id
  const kolida = enabled.filter((device) => is_kolida_device(device))
  if (kolida.length === 1) return kolida[0]!.id
  return enabled.length === 1 ? enabled[0]!.id : ''
}

export function has_kolida_aim(point: StationPoint | undefined, mode: unknown): boolean {
  const faces = point?.learned_faces
  if (!_is_record(faces)) return false
  return ['face_i', 'face_ii'].some(key => {
    if (mode && mode !== 'per_point_two_face' && key !== mode) return false
    const face = faces[key]
    return _is_record(face) && typeof face.hz_rad === 'number' && typeof face.v_rad === 'number'
      && face.hz_rad >= 0 && face.hz_rad < Math.PI * 2
      && (key === 'face_i' ? face.v_rad > 0 && face.v_rad < Math.PI
        : face.v_rad > Math.PI && face.v_rad < Math.PI * 2)
  })
}

export function get_kolida_cycle_error(
  device: StationDevice, cycle: Record<string, unknown>, points: StationPoint[], setups: StationSetup[],
): string {
  const setupId = cycle.setup_id || device.options?.setup_id || device.id
  if (!setups.some(item => item.id === setupId)) return 'Выберите стояние для KTS-591.'
  if (!Array.isArray(cycle.point_ids) || !cycle.point_ids.length) return 'Выберите пункты цикла.'
  const missing = cycle.point_ids.filter(key => !has_kolida_aim(points.find(point => point.id === key), cycle.face_mode))
  return missing.length ? 'Сначала выполните Learn для пунктов ' + missing.join(', ') : ''
}

export async function verify_kolida_device(
  connection: StationConnection, device_id: string, serial: string,
): Promise<void> {
  const devices = await read_station_devices(connection)
  const matches = devices.filter(item => item.id === device_id)
  const device = matches[0]
  if (matches.length !== 1 || !device?.enabled || !is_kolida_device(device)
    || !/^[0-9]+$/.test(serial) || device.options?.kolida_serial !== serial) {
    throw new Error('Конфигурация KTS-591 изменилась. Обновите список и сверьте серийный номер.')
  }
  const { leica_sessions } = await read_station_status(connection)
  const session = _is_record(leica_sessions) ? leica_sessions[device_id] : null
  if (!_is_record(session) || session.driver !== 'kolida_kts591' || session.device_id !== device_id
    || session.available === false) {
    throw new Error('Станция не подтвердила активный драйвер KTS-591.')
  }
  if ((session.kolida_pending && session.recovery_available !== true) || session.motion_stop_required) {
    throw new Error('Предыдущая операция не подтверждена. Проверьте прибор и нажмите «Сбросить незавершённую команду» в разделе «Ручное управление».')
  }
  if ((!Array.isArray(session.face_modes) || !session.face_modes.includes('face_i'))) {
    throw new Error('Драйвер станции не подтвердил поддержку измерений на круге I.')
  }
}

export async function read_kolida_sequence(
  connection: StationConnection, device_id: string, serial: string,
  operation: 'manual' | 'learn' | 'measure' | 'cycle' | 'reset_pending' = 'manual',
): Promise<number> {
  const devices = await read_station_devices(connection)
  const matches = devices.filter(item => item.id === device_id)
  const device = matches[0]
  if (matches.length !== 1 || !device?.enabled || !is_kolida_device(device)
    || !/^[0-9]+$/.test(serial) || device.options?.kolida_serial !== serial) {
    throw new Error('Конфигурация KTS-591 изменилась. Обновите список и сверьте серийный номер.')
  }
  const { leica_sessions } = await read_station_status(connection)
  const session = _is_record(leica_sessions) ? leica_sessions[device_id] : null
  if (!_is_record(session) || session.driver !== 'kolida_kts591' || session.device_id !== device_id
    || session.available === false || typeof session.next_sequence !== 'number'
    || !Number.isSafeInteger(session.next_sequence) || session.next_sequence < 1) {
    throw new Error('Станция не подтвердила активный драйвер KTS-591 и номер команды.')
  }
  const has_pending = Boolean(session.kolida_pending || session.motion_stop_required)
  if (operation === 'reset_pending') {
    if (!has_pending) throw new Error('Нет незавершённых команд для сброса.')
    return session.next_sequence
  }
  if (has_pending) {
    throw new Error('Предыдущая команда не подтверждена. Проверьте прибор и нажмите «Сбросить незавершённую команду» в разделе «Ручное управление».')
  }
  if (operation !== 'manual' && (!Array.isArray(session.face_modes) || !session.face_modes.includes('face_i'))) {
    throw new Error('Драйвер станции не подтвердил поддержку измерений на круге I.')
  }
  return session.next_sequence
}

export async function reset_kolida_pending(
  connection: StationConnection, device_id: string,
): Promise<Record<string, unknown>> {
  const response = await run_station_command(connection, 'reset_pending', { device_id })
  const result = _is_record(response) && response.ok === true ? response.result : null
  if (_is_record(result) && result.reason === 'no_pending_command') {
    throw new Error('Нет незавершённых команд для сброса.')
  }
  if (!_is_record(result) || result.ok !== true || result.reset !== true
    || result.device_id !== device_id || result.driver !== 'kolida_kts591') {
    throw new Error('Станция не подтвердила остановку и сброс. Проверьте прибор и журнал.')
  }
  return result
}

function is_valid_step_result(result: Record<string, unknown>): boolean {
  const errors = result.error_arcsec
  if (!Array.isArray(errors) || errors.length !== 2 || !errors.every(Number.isFinite)) return false
  const target = result.target_rad
  if (Array.isArray(target) && target.length === 2 && target.every(Number.isFinite)
    && target[1] > Math.PI && target[1] < 2 * Math.PI) {
    return Math.abs(errors[0]) <= 2 && Math.abs(errors[1]) <= 4.1
  }
  return Math.hypot(...errors) <= 2
}

export async function execute_kolida_command(
  connection: StationConnection, device_id: string, sequence: number, command: KolidaCommand,
): Promise<Record<string, unknown>> {
  const { action, ...params } = command
  const response = await run_station_command(connection, action, { device_id, sequence, ...params })
  const result = _is_record(response) && response.ok === true ? response.result : null
  if (!_is_record(result) || result.ok !== true || result.device_id !== device_id || result.sequence !== sequence
    || (action === 'kolida_distance' && (typeof result.slope_distance_m !== 'number'
      || !Number.isFinite(result.slope_distance_m) || result.slope_distance_m <= 0))
    || (action === 'kolida_step' && !is_valid_step_result(result))
    || (action === 'kolida_park' && result.parked_downward !== true)
    || (action === 'kolida_atr' && result.centering_verified !== false)
    || (action === 'kolida_stop' && (result.acknowledged !== true || result.stop_confirmed !== false))) {
    throw new Error('Некорректный ответ KTS-591.')
  }
  return result
}

export async function read_station_points(connection: StationConnection): Promise<StationPoint[]> {
  const records = await _read_catalog_records(
    connection,
    `${STATION_API_PREFIX}/config/points`,
    'пункты',
  )
  return records.map((record): StationPoint => {
    if (typeof record.id !== 'string') {
      throw new Error('Узел вернул пункт без идентификатора.')
    }
    return { ...record, id: record.id }
  })
}

export async function read_station_setups(connection: StationConnection): Promise<StationSetup[]> {
  const result = await station_request<unknown>(
    connection,
    `${STATION_API_PREFIX}/config/setups`,
  )
  if (!_is_record(result)) {
    throw new Error('Узел вернул некорректный список установок.')
  }
  return Object.entries(result).map(([setup_id, value]): StationSetup => {
    if (!_is_record(value)) {
      throw new Error('Узел вернул установку без параметров.')
    }
    return {
      ...value,
      id: typeof value.id === 'string' ? value.id : setup_id,
    }
  })
}

export async function read_station_discovered_devices(
  connection: StationConnection,
): Promise<StationDeviceDiscovery> {
  const result = await station_request<unknown>(
    connection,
    `${STATION_API_PREFIX}/devices/discovered`,
  )
  if (!_is_record(result)
    || typeof result.started !== 'boolean'
    || typeof result.interval_seconds !== 'number'
    || !Number.isFinite(result.interval_seconds)
    || !Array.isArray(result.known_ports)
    || !result.known_ports.every((port) => typeof port === 'string')
    || !_is_record(result.detected)
    || (result.last_scan !== null && typeof result.last_scan !== 'string')) {
    throw new Error('Узел вернул некорректный статус обнаружения приборов.')
  }
  const detected = Object.entries(result.detected).map(([port, value]): StationDetectedDevice => {
    if (!_is_record(value)
      || typeof value.device_id !== 'string'
      || (value.port !== undefined && typeof value.port !== 'string')
      || (value.baud !== undefined
        && (typeof value.baud !== 'number' || !Number.isFinite(value.baud)))
      || (value.registered !== undefined && typeof value.registered !== 'boolean')
      || (value.already_registered !== undefined && typeof value.already_registered !== 'boolean')) {
      throw new Error('Узел вернул некорректное обнаруженное устройство.')
    }
    return {
      device_id: value.device_id,
      port: typeof value.port === 'string' ? value.port : port,
      ...(typeof value.baud === 'number' ? { baud: value.baud } : {}),
      ...(typeof value.registered === 'boolean' ? { registered: value.registered } : {}),
      ...(typeof value.already_registered === 'boolean'
        ? { already_registered: value.already_registered }
        : {}),
    }
  })
  return {
    started: result.started,
    interval_seconds: result.interval_seconds,
    known_ports: result.known_ports,
    detected,
    last_scan: typeof result.last_scan === 'string' ? result.last_scan : null,
  }
}

function _normalize_station_cycle(item: unknown): StationCycle | null {
  if (!_is_record(item)) return null

  // Field_Node returns the JSON stored in config/cycles.json. Older valid
  // configurations predate cycle_type, sensor_ids and schedule; its
  // CycleConfig dataclass supplies these defaults when loading the same file.
  // Mirror those defaults here instead of rejecting the station's raw JSON.
  const cycle_type = item.cycle_type === undefined ? 'leica' : item.cycle_type
  const enabled = item.enabled === undefined ? true : item.enabled
  const point_ids = item.point_ids === undefined ? [] : item.point_ids
  const sensor_ids = item.sensor_ids === undefined ? [] : item.sensor_ids
  const schedule = item.schedule == null ? { enabled: false } : item.schedule

  if (typeof item.id !== 'string' || !item.id
    || typeof item.name !== 'string'
    || typeof item.interval_seconds !== 'number'
    || !Number.isFinite(item.interval_seconds) || item.interval_seconds < 1
    || !Number.isInteger(item.interval_seconds)
    || (cycle_type !== 'leica' && cycle_type !== 'sensors')
    || typeof enabled !== 'boolean'
    || (item.device_id !== undefined && typeof item.device_id !== 'string')
    || (item.setup_id !== undefined && typeof item.setup_id !== 'string')
    || (item.face_mode !== undefined && typeof item.face_mode !== 'string')
    || !Array.isArray(point_ids) || !point_ids.every((point_id) => typeof point_id === 'string')
    || !Array.isArray(sensor_ids) || !sensor_ids.every((sensor_id) => typeof sensor_id === 'string')
    || (item.sensor_id !== undefined && typeof item.sensor_id !== 'string')
    || !_is_record(schedule)
    || typeof schedule.enabled !== 'boolean'
    || !['start_time', 'end_time', 'start_date', 'end_date'].every((field) => {
      const value = schedule[field]
      return value === undefined || typeof value === 'string'
    })) {
    return null
  }

  return {
    ...item,
    id: item.id,
    name: item.name,
    interval_seconds: item.interval_seconds,
    cycle_type,
    enabled,
    point_ids,
    sensor_ids,
    schedule: schedule as StationCycleSchedule,
  } as StationCycle
}

export async function read_station_cycles(connection: StationConnection): Promise<StationCycle[]> {
  const result = await station_request<unknown>(connection, `${STATION_API_PREFIX}/config/cycles`)
  if (!Array.isArray(result)) throw new Error('Станция вернула некорректный список циклов.')
  const cycles = result.map(_normalize_station_cycle)
  if (cycles.some((cycle) => cycle === null)) {
    throw new Error('Станция вернула цикл, не соответствующий контракту Field_Node.')
  }
  return cycles as StationCycle[]
}

export async function read_station_recent_data(
  connection: StationConnection, limit = 20, kind?: string,
): Promise<StationRecentData> {
  const safe_limit = Math.max(1, Math.min(1000, Math.trunc(limit)))
  const kind_query = kind ? `&kind=${encodeURIComponent(kind)}` : ''
  const result = await station_request<StationRecentData>(
    connection,
    `${STATION_API_PREFIX}/data/recent?limit=${safe_limit}${kind_query}`,
  )
  if (!result || !Array.isArray(result.records) || typeof result.count !== 'number') {
    throw new Error('Станция вернула некорректный список последних записей.')
  }
  return result
}


export async function read_station_config_schema(connection: StationConnection): Promise<Record<string, any>> {
  return station_request<Record<string, any>>(connection, `${STATION_API_PREFIX}/config/schema`)
}

export async function read_station_config_section(
  connection: StationConnection, section: StationConfigSection,
): Promise<unknown> {
  return station_request<unknown>(connection, `${STATION_API_PREFIX}/config/${section}`)
}

export async function run_station_command(
  connection: StationConnection, action: StationCommandAction, payload: Record<string, unknown> = {},
): Promise<unknown> {
  return station_request<unknown>(connection, `${STATION_API_PREFIX}/command`, {
    method: 'POST', body: { action, payload },
  })
}

export async function patch_station_config(
  connection: StationConnection,
  section: StationConfigSection,
  patch: Record<string, unknown>,
  item_id?: string,
): Promise<unknown> {
  // The Android WebView bridge uses HttpURLConnection, whose supported request
  // methods vary by Android release. Keep the existing HTTP command contract on
  // APK; browsers use the native PATCH endpoints exposed by Field_Node.
  if (window.GeosyncStationBridge) {
    return run_station_command(connection, 'patch_config', {
      section, ...(item_id ? { item_id } : {}), patch,
    })
  }
  const safe_section = encodeURIComponent(section)
  const path = item_id
    ? `${STATION_API_PREFIX}/config/${safe_section}/${encodeURIComponent(item_id)}`
    : `${STATION_API_PREFIX}/config/${safe_section}`
  return station_request<unknown>(connection, path, { method: 'PATCH', body: patch })
}

export async function create_station_device_config(
  connection: StationConnection,
  device: Record<string, unknown>,
): Promise<{ ok: true; result: StationDeviceConfigResult }> {
  const id = String(device.id ?? '').trim()
  if (!id) throw new Error('Укажите идентификатор прибора.')
  // Android WebView bridge uses the command endpoint because the native
  // bridge has a narrower HTTP-method surface. Both transports dispatch to
  // the same Field_Node update_device_config contract.
  if (window.GeosyncStationBridge) {
    return run_station_command(connection, 'update_device_config', { device, previous_id: id }) as Promise<{ ok: true; result: StationDeviceConfigResult }>
  }
  return station_request<{ ok: true; result: StationDeviceConfigResult }>(connection, `${STATION_API_PREFIX}/devices/${encodeURIComponent(id)}/config`, {
    method: 'POST', body: device,
  })
}

export async function create_station_config_entry(
  connection: StationConnection,
  section: Extract<StationConfigSection, 'cycles' | 'points' | 'setups'>,
  entry: Record<string, unknown>,
): Promise<unknown> {
  // Android uses the same Field_Node command contract as the browser API,
  // routed through the restricted native bridge. Field_Node remains the sole
  // owner of validation and persistence for configuration entries.
  if (window.GeosyncStationBridge) {
    return run_station_command(connection, 'add_config_entry', { section, entry })
  }
  return station_request<unknown>(connection, `${STATION_API_PREFIX}/config/${section}`, {
    method: 'POST', body: entry,
  })
}

export async function read_station_config_references(
  connection: StationConnection,
  section: Extract<StationConfigSection, 'devices' | 'points' | 'cycles' | 'setups'>,
  item_id: string,
): Promise<{ section: string; id: string; references: Array<{ type: string; id: string; name?: string }>; cycles_to_remove: string[] }> {
  const safe_id = String(item_id).trim()
  if (!safe_id) throw new Error('Не указан идентификатор конфигурации.')
  if (window.GeosyncStationBridge) {
    const response = await run_station_command(connection, 'get_config_references', { section, item_id: safe_id })
    const result = _is_record(response) && response.ok === true ? response.result : null
    if (!_is_record(result) || result.section !== section || result.id !== safe_id
      || !Array.isArray(result.references) || !Array.isArray(result.cycles_to_remove)) {
      throw new Error('Станция не подтвердила список зависимостей.')
    }
    return { section, id: safe_id, references: result.references, cycles_to_remove: result.cycles_to_remove }
  }
  return station_request<{ section: string; id: string; references: Array<{ type: string; id: string; name?: string }>; cycles_to_remove: string[] }>(connection,
    `${STATION_API_PREFIX}/config/${encodeURIComponent(section)}/${encodeURIComponent(safe_id)}/references`,
    { method: 'GET' })
}

export async function delete_station_config_entry(
  connection: StationConnection,
  section: Extract<StationConfigSection, 'devices' | 'points' | 'cycles' | 'setups'>,
  item_id: string,
  options: { delete_setup?: boolean } = {},
): Promise<unknown> {
  const safe_id = String(item_id).trim()
  if (!safe_id) throw new Error('Не указан идентификатор конфигурации.')
  if (window.GeosyncStationBridge) {
    return run_station_command(connection, 'delete_config_entry', { section, item_id: safe_id, ...options })
  }
  return station_request<unknown>(connection,
    `${STATION_API_PREFIX}/config/${encodeURIComponent(section)}/${encodeURIComponent(safe_id)}${options.delete_setup ? '?delete_setup=true' : ''}`,
    { method: 'DELETE' })
}

export async function reset_station_config(
  connection: StationConnection,
  section: 'points' | 'cycles' | 'setups' | 'all',
): Promise<unknown> {
  if (window.GeosyncStationBridge) return run_station_command(connection, 'reset_config', { section })
  return station_request<unknown>(connection,
    `${STATION_API_PREFIX}/config/reset/${encodeURIComponent(section)}`, { method: 'POST', body: {} })
}

export async function delete_station_measurements(connection: StationConnection): Promise<unknown> {
  return run_station_command(connection, 'delete_measurements')
}

export async function download_station_export(connection: StationConnection): Promise<string> {
  _require_bearer_token(connection)
  const root_url = _normalize_base_url(connection.base_url)
  const api_base_url = connection.api_base_url
    ? _validate_api_base_url(connection.api_base_url, root_url)
    : `${root_url}${STATION_API_PREFIX}`
  if (window.GeosyncStationBridge) {
    const bridge = window.GeosyncStationBridge
    const request_id = `station-${++next_request_id}`
    window.__geosyncStationResponse ??= (response_id, status, response_body) => {
      const pending = pending_requests.get(response_id)
      if (!pending) return
      clearTimeout(pending.timeout_id)
      pending_requests.delete(response_id)
      pending.resolve({ status, body: response_body })
    }
    const response = await new Promise<StationBridgeResponse>((resolve, reject) => {
      const timeout_id = setTimeout(() => {
        pending_requests.delete(request_id)
        reject(new Error('Истекло время ожидания экспорта станции.'))
      }, 660_000)
      pending_requests.set(request_id, { resolve, reject, timeout_id })
      bridge.download(request_id, api_base_url, connection.token.trim(), '/data/export')
    })
    const download_result = await _read_response<{ message?: string; download_id?: number }>(
      response.status, response.body, connection.token.trim(),
    )
    if (!Number.isSafeInteger(download_result.download_id) || !download_result.download_id) {
      throw new Error('Android не вернул идентификатор загрузки архива.')
    }
    const download_id = download_result.download_id
    if (!bridge.downloadStatus) throw new Error('APK не поддерживает проверку завершения скачивания. Обновите Android-приложение.')
    const started_at = Date.now()
    while (Date.now() - started_at < 15 * 60_000) {
      const status_request_id = `station-${++next_request_id}`
      const status_response = await new Promise<StationBridgeResponse>((resolve, reject) => {
        const timeout_id = setTimeout(() => {
          pending_requests.delete(status_request_id)
          reject(new Error('Не удалось получить статус скачивания архива.'))
        }, 10_000)
        pending_requests.set(status_request_id, { resolve, reject, timeout_id })
        try {
          bridge.downloadStatus!(status_request_id, download_id)
        } catch (error) {
          clearTimeout(timeout_id)
          pending_requests.delete(status_request_id)
          reject(error instanceof Error ? error : new Error('Не удалось проверить статус загрузки.'))
        }
      })
      const download_status = await _read_response<{ state: string; reason?: number; local_uri?: string }>(
        status_response.status, status_response.body,
      )
      if (download_status.state === 'successful') {
        return `Архив успешно скачан. ${download_status.local_uri || 'Файл сохранён в загрузках Android.'}`
      }
      if (download_status.state === 'failed') {
        throw new Error(`Android не смог скачать архив (код ошибки ${download_status.reason ?? 'неизвестен'}).`)
      }
      await new Promise((resolve) => setTimeout(resolve, 1500))
    }
    throw new Error('Скачивание архива не завершилось за 15 минут. Проверьте уведомления Android.')
  }
  const dev_station_target = import.meta.env.DEV && import.meta.env.VITE_DEV_STATION_TARGET
  const use_dev_proxy = Boolean(
    dev_station_target && new URL(api_base_url).origin !== window.location.origin,
  )
  if (!use_dev_proxy && new URL(api_base_url).origin !== window.location.origin) {
    throw new Error('Для скачивания архива в браузере требуется same-origin proxy; используйте APK.')
  }
  const export_url = use_dev_proxy
    ? `/station-api${STATION_API_PREFIX}/data/export`
    : `${api_base_url}/data/export`
  const response = await fetch(export_url, {
    headers: { Authorization: `Bearer ${connection.token.trim()}`, Accept: 'application/zip' },
  })
  if (!response.ok) {
    const detail = await response.text()
    throw new StationApiError(response.status, detail.split(connection.token.trim()).join('[REDACTED]'))
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'geosync-export.zip'
  anchor.click()
  URL.revokeObjectURL(url)
  return 'Архив geosync-export.zip подготовлен для скачивания.'
}

export async function run_station_cycle(
  connection: StationConnection,
  cycle_id: string,
): Promise<StationCycleRunResponse> {
  if (!cycle_id.trim() || cycle_id === '.' || cycle_id === '..'
    || cycle_id.includes('/') || cycle_id.includes('\\')
    || /[\u0000-\u001f]/.test(cycle_id)) {
    return Promise.reject(new Error('Идентификатор цикла содержит неподдерживаемые символы.'))
  }
  const response = await station_request<unknown>(
    connection,
    `${STATION_API_PREFIX}/cycles/${encodeURIComponent(cycle_id)}/run`,
    {
      method: 'POST',
    },
  )
  if (!_is_cycle_run_response(response)) {
    throw new Error('Станция вернула неполную сводку выполнения цикла.')
  }
  return response
}


function _validate_station_id(value: string, label: string): string {
  if (!value.trim() || value === '.' || value === '..' || value.includes('/') || value.includes('\\')
    || /[\u0000-\u001f]/.test(value)) {
    throw new Error(`${label} содержит неподдерживаемые символы.`)
  }
  return encodeURIComponent(value)
}

export async function aim_station_telescope(
  connection: StationConnection,
  device_id: string,
  horizontal_delta_deg: number,
  vertical_delta_deg: number,
): Promise<{ ok: true; result: Record<string, unknown> }> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  if (!Number.isFinite(horizontal_delta_deg) || !Number.isFinite(vertical_delta_deg)
    || Math.abs(horizontal_delta_deg) > 5 || Math.abs(vertical_delta_deg) > 5
    || (horizontal_delta_deg !== 0 && Math.abs(horizontal_delta_deg) < 0.001)
    || (vertical_delta_deg !== 0 && Math.abs(vertical_delta_deg) < 0.001)
    || (horizontal_delta_deg === 0 && vertical_delta_deg === 0)) {
    throw new Error('Недопустимый шаг управления тахеометром.')
  }
  return station_request(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/aim`, {
    method: 'POST',
    body: { horizontal_delta_deg, vertical_delta_deg },
  })
}

export async function position_station_telescope(
  connection: StationConnection, device_id: string,
  horizontal_angle_deg: number, vertical_angle_deg: number,
): Promise<{ ok: true; result: Record<string, unknown> }> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  if (!Number.isFinite(horizontal_angle_deg) || !Number.isFinite(vertical_angle_deg)
    || horizontal_angle_deg < 0 || horizontal_angle_deg >= 360
    || vertical_angle_deg < 0 || vertical_angle_deg > 360) {
    throw new Error('Укажите Hz от 0 до 360° и V от 0 до 360°.')
  }
  return station_request(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/aim`, {
    method: 'POST', body: { horizontal_angle_deg, vertical_angle_deg },
  })
}

export async function activate_station_telescope(
  connection: StationConnection, device_id: string,
): Promise<unknown> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  return station_request(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/activate`, { method: 'POST' })
}

export async function read_station_telescope_face(
  connection: StationConnection, device_id: string,
): Promise<{ ok: true; result: { face: 'face_i' | 'face_ii'; angles_rad?: number[] | null } }> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  return station_request(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/face`, { method: 'GET' })
}

export async function set_station_telescope_face(
  connection: StationConnection, device_id: string, face: 'face_i' | 'face_ii',
): Promise<{ ok: true; result: { face: 'face_i' | 'face_ii'; angles_rad?: number[] | null } }> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  return station_request(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/face`, {
    method: 'POST', body: { face },
  })
}

export async function reset_station_telescope_pending(
  connection: StationConnection, device_id: string,
): Promise<{ ok: true; result: { ok: boolean; reset: boolean; reason?: string; message?: string } }> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  const response = await station_request<unknown>(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/reset-pending`, { method: 'POST' })
  const result = _is_record(response) && response.ok === true ? response.result : null
  if (_is_record(result) && result.reason === 'no_pending_command') {
    return { ok: true, result: { ok: false, reset: false, reason: 'no_pending_command' } }
  }
  if (!_is_record(result) || result.device_id !== device_id || result.ok !== true || result.reset !== true) {
    throw new Error('Станция не подтвердила остановку и сброс. Проверьте прибор и журнал.')
  }
  return { ok: true, result: { ok: true, reset: true, message: typeof result.message === 'string' ? result.message : undefined } }
}

export async function park_station_telescope(
  connection: StationConnection, device_id: string,
): Promise<unknown> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  return station_request(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/park`, { method: 'POST' })
}

export async function learn_station_point(
  connection: StationConnection,
  device_id: string,
  payload: { point_id: string; setup_id?: string; face_mode: string; use_atr: boolean; point_name?: string; numeric_id?: number; create_if_missing?: boolean },
): Promise<unknown> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  return station_request<unknown>(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/learn`, {
    method: 'POST', body: payload,
  })
}

export async function measure_station_point(
  connection: StationConnection,
  device_id: string,
  payload: { point_ids: string[]; setup_id?: string; face_mode: string; use_atr: boolean; allow_single_face: boolean },
): Promise<unknown> {
  const safe_device_id = _validate_station_id(device_id, 'ID тахеометра')
  return station_request<unknown>(connection, `${STATION_API_PREFIX}/tps/${safe_device_id}/measure`, {
    method: 'POST', body: payload,
  })
}

export async function patch_station_cycle(
  connection: StationConnection,
  cycle_id: string,
  patch: { schedule: StationCycleSchedule },
): Promise<unknown> {
  _validate_station_id(cycle_id, 'ID цикла')
  return station_request<unknown>(connection, `${STATION_API_PREFIX}/command`, {
    method: 'POST',
    body: { action: 'patch_config', payload: { section: 'cycles', item_id: cycle_id, patch } },
  })
}

export async function read_station_logs(
  connection: StationConnection,
  lines = 100,
): Promise<string> {
  const safe_lines = Math.max(1, Math.min(1000, Math.trunc(lines)))
  const response = await station_request<unknown>(connection, `${STATION_API_PREFIX}/command`, {
    method: 'POST', body: { action: 'logs', payload: { lines: safe_lines } },
  })
  if (!_is_record(response) || !_is_record(response.result)
    || !Array.isArray(response.result.lines)
    || !response.result.lines.every((line) => typeof line === 'string')) {
    throw new Error('Станция вернула некорректный вывод журнала.')
  }
  return response.result.lines.join('\n') || 'Журнал пуст.'
}

export async function kolida_recovery_action(connection: StationConnection, device_id: string, action: 'cancel-all' | 'check-after-restart'): Promise<{ok: true; result: {ok: boolean; message?: string; motion_blocked?: boolean}}> {
  const id = _validate_station_id(device_id, 'ID тахеометра')
  return station_request(connection, `${STATION_API_PREFIX}/tps/${id}/${action}`, {method: 'POST'})
}

export async function kolida_unlock_motion(connection: StationConnection, device_id: string): Promise<{ok: true; result: {ok: boolean; message?: string; motion_blocked?: boolean}}> {
  const id = _validate_station_id(device_id, 'ID тахеометра')
  return station_request(connection, `${STATION_API_PREFIX}/tps/${id}/unlock-motion`, {
    method: 'POST', body: {confirm_physical_restart: true, confirm_stationary: true},
  })
}
