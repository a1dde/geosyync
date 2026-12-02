/**
 * The only way this client reaches anything.
 *
 * Everything goes to the backend API. The application API, the instruments and
 * the database are never contacted from the browser.
 */

import { get_operation_token } from './session'
import { format_operation_error } from '@/domain/operator_text'
import type {
  CoreSensors,
  CycleProgress,
  InstrumentInfo,
  SequenceSchedule,
  SchedulerState,
  RelayRequest,
  AlignmentRequest,
  AlignmentResponse,
  ApplicationStatus,
  BasicMeasure,
  Connection,
  ConnectionPatch,
  ConnectionWrite,
  CycleSequence,
  CycleSequencePatch,
  CycleSequenceWrite,
  Group,
  GroupWrite,
  ListQuery,
  LearnConfirmation,
  LearnPointRequest,
  LearnPreview,
  MeasurementCycle,
  MeasurementCycleDetail,
  MeasurementRunRequest,
  MeasurementRunResponse,
  Method,
  OrientationRequest,
  OrientationResponse,
  OrientationPreprocessing,
  Point,
  PointCurrent,
  PointPatch,
  PointStatus,
  PointWrite,
  PositToRequest,
  Readiness,
  Sensor,
  SensorDriver,
  SensorPatch,
  SensorTestResult,
  SensorCreate,
  ServiceVersion,
  TpsAutodetect,
  TpsStation,
  TpsMeasurement,
  TpsMeasurementWrite,
  TpsSetupWrite,
  TpsSetupPatch,
} from './types'

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(format_operation_error(status, detail))
    this.name = 'ApiError'
  }

  /** The administrative layer must mint a new token. */
  get isUnauthorised(): boolean {
    return this.status === 401 || this.status === 403
  }

  /** The deployment cannot serve the request right now. */
  get isUpstreamFailure(): boolean {
    return this.status === 502 || this.status === 503 || this.status === 504
  }
}

function _build_query(query: ListQuery | undefined): string {
  if (!query) {
    return ''
  }
  const params = new URLSearchParams()
  if (query.skip !== undefined) params.set('skip', String(query.skip))
  if (query.search) params.set('search', query.search)
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.order_by) params.set('order_by', query.order_by)
  if (query.descending) params.set('descending', 'true')
  for (const expression of query.where ?? []) {
    params.append('where', expression)
  }
  const encoded = params.toString()
  return encoded ? `?${encoded}` : ''
}

async function _read_detail(response: Response): Promise<string> {
  try {
    const body = await response.json()
    if (typeof body?.detail === 'string') {
      return body.detail
    }
    if (Array.isArray(body?.detail)) {
      // Validation errors arrive as a list of field reports.
      return body.detail
        .map((entry: { loc?: unknown[]; msg?: string }) =>
          `${(entry.loc ?? []).join('.')}: ${entry.msg ?? 'invalid value'}`,
        )
        .join('; ')
    }
  } catch {
    // Body is missing or not JSON; fall through to the status text.
  }
  return response.statusText || `HTTP ${response.status}`
}

async function _request<T>(
  method: string,
  path: string,
  options: { body?: unknown; query?: ListQuery } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const token = get_operation_token()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(`${BASE_URL}${path}${_build_query(options.query)}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })

  if (!response.ok) {
    throw new ApiError(response.status, await _read_detail(response))
  }
  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return undefined as T
  }
  const text = await response.text()
  return text ? JSON.parse(text) as T : undefined as T
}

export const api = {
  version: () => _request<ServiceVersion>('GET', '/version'),
  readiness: () => _request<Readiness>('GET', '/health/ready'),

  /** Names of the monitoring objects the server holds. */
  current_project: () => _request<string>('GET', '/api/projects/current'),
  projects: () => _request<string[]>('GET', '/api/projects/'),

  points: (query?: ListQuery) => _request<Point[]>('GET', '/api/points/', { query }),
  point: (point_id: number) => _request<Point>('GET', `/api/points/${point_id}`),
  point_current: (point_id: number) => _request<PointCurrent | null>('GET', `/api/core/points/${point_id}/current`),
  create_point: (body: PointWrite) => _request<Point>('POST', '/api/points/', { body }),
  update_point: (point_id: number, body: PointPatch) =>
    _request<Point>('PUT', `/api/points/${point_id}`, { body }),
  delete_point: (point_id: number) => _request<Point>('DELETE', `/api/points/${point_id}`),
  relay_point: (point_id: number, body: RelayRequest) =>
    _request<Point>('POST', `/api/points/${point_id}/relay`, { body }),
  point_statuses: (query?: ListQuery) =>
    _request<PointStatus[]>('GET', '/api/pt_statuses/', { query }),

  groups: (query?: ListQuery) => _request<Group[]>('GET', '/api/groups/', { query }),
  create_group: (body: GroupWrite) => _request<Group>('POST', '/api/groups/', { body }),
  update_group: (group_id: number, body: GroupWrite) =>
    _request<Group>('PUT', `/api/groups/${group_id}`, { body }),
  group_points: (group_id: number) => _request<Point[]>('GET', `/api/groups/${group_id}/points`),
  subscribe_points: (group_id: number, point_ids: number[]) =>
    _request<Point[]>('POST', `/api/groups/${group_id}/points/${encodeURIComponent(point_ids.join(','))}`, { body: { point_ids: point_ids } }),
  unsubscribe_points: (group_id: number, point_ids: number[]) =>
    _request<Point[]>('DELETE', `/api/groups/${group_id}/points/${encodeURIComponent(point_ids.join(','))}`, { body: { point_ids: point_ids } }),

  connections: (query?: ListQuery) =>
    _request<Connection[]>('GET', '/api/connections/', { query }),
  create_connection: (body: ConnectionWrite) =>
    _request<Connection>('POST', '/api/connections/', { body }),
  update_connection: (connection_id: number, body: ConnectionPatch) =>
    _request<Connection>('PUT', `/api/connections/${connection_id}`, { body }),
  test_connection: (connection: Connection) =>
    _request<Connection>('POST', '/api/conn_test', { body: connection }),
  test_measurement: () => _request<void>('GET', '/api/meas_test'),
  /** Scans the field box's serial ports for a total station; can take a minute. */
  autodetect_tps: (preferred_baud: number) =>
    _request<TpsAutodetect>('POST', `/api/tps_autodetect?preferred_baud=${encodeURIComponent(preferred_baud)}`),
  tps_stations: () => _request<TpsStation[]>('GET', '/api/connections/tps_setups'),
  create_tps_setup: (body: TpsSetupWrite) =>
    _request<TpsStation>('POST', '/api/tps_setups/', { body }),
  update_tps_setup: (setup_id: number, body: TpsSetupPatch) =>
    _request<TpsStation>('PUT', `/api/tps_setups/${setup_id}`, { body }),
  save_orientation: (record_id: number, setup: TpsSetupPatch, observations: Omit<TpsMeasurementWrite, 'cycle_id' | 'setup_id'>[]) =>
    _request<TpsStation>('POST', `/api/tps_setups/${record_id}/orientation`, { body: { setup, observations } }),
  create_tps_measurement: (body: TpsMeasurementWrite) =>
    _request<TpsMeasurement>('POST', '/api/tps_meas/', { body }),

  sensors: (query?: ListQuery) => _request<Sensor[]>('GET', '/api/sensors/', { query }),
  sensor_drivers: () => _request<SensorDriver[]>('GET', '/api/sensors/drivers'),
  create_sensor: (body: SensorCreate) => _request<Sensor>('POST', '/api/sensors/', { body }),
  update_sensor: (sensor_id: number, body: SensorPatch) =>
    _request<Sensor>('PUT', `/api/sensors/${sensor_id}`, { body }),
  test_sensor: (sensor_id: number) =>
    _request<SensorTestResult>('POST', `/api/sensors/${sensor_id}/test`),

  cycle_sequences: (query?: ListQuery) =>
    _request<CycleSequence[]>('GET', '/api/cycle_seq/', { query }),
  cycle_sequence: (sequence_id: number) => _request<CycleSequence>('GET', `/api/cycle_seq/${sequence_id}`),
  create_cycle_sequence: (body: CycleSequenceWrite) =>
    _request<CycleSequence>('POST', '/api/cycle_seq/', { body }),
  update_cycle_sequence: (sequence_id: number, body: CycleSequencePatch) =>
    _request<CycleSequence>('PUT', `/api/cycle_seq/${sequence_id}`, { body }),
  cycle_sequence_groups: (sequence_id: number) =>
    _request<Group[]>('GET', `/api/cycle_seq/${sequence_id}/groups`),
  subscribe_sequence_groups: (sequence_id: number, group_ids: number[]) =>
    _request<Group[]>(
      'POST',
      `/api/cycle_seq/${sequence_id}/groups/${encodeURIComponent(group_ids.join(','))}`,
      { body: { grps_ids: group_ids } },
    ),
  unsubscribe_sequence_groups: (sequence_id: number, group_ids: number[]) =>
    _request<Group[]>(
      'DELETE',
      `/api/cycle_seq/${sequence_id}/groups/${encodeURIComponent(group_ids.join(','))}`,
      { body: { grps_ids: group_ids } },
    ),
  methods: (query?: ListQuery) => _request<Method[]>('GET', '/api/methods/', { query }),

  tps_cycle_history: (filters?: { skip: number; limit: number; cycle_id?: number; day?: string }) => {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(filters ?? {})) {
      if (value !== undefined) query.set(key, String(value))
    }
    const search = query.toString()
    return _request<MeasurementCycle[]>('GET', '/api/measurement-cycles/' + (search ? '?' + search : ''))
  },
  measurement_cycles: (query?: ListQuery) =>
    _request<MeasurementCycle[]>('GET', '/api/meas_cycles/', { query }),
  measurement_cycle: (cycle_id: number) =>
    _request<MeasurementCycleDetail>('GET', `/api/measurement-cycles/${cycle_id}`),
  cycle_observations: (cycle_id: number) =>
    _request<{ id: number; sensor: number }[]>('GET', '/api/observations/', { query: { where: [`cycle:${cycle_id}`], limit: 1000 } }),
  observation_values: (observation_id: number) =>
    _request<{ id: number; seq_num: number; val_name: number; val_float: number | null; val_int: number | null; val_text: string | null }[]>(
      'GET', '/api/obs_results/', { query: { where: [`obs:${observation_id}`], limit: 1000 } },
    ),
  observation_names: () =>
    _request<{ id: number; name: string }[]>('GET', '/api/obs_val_names/', { query: { limit: 1000 } }),

  /** Offsets of a stored cycle's points from the line between two reference marks. */
  check_alignment: (body: AlignmentRequest) =>
    _request<AlignmentResponse>('POST', '/api/alignment/check', { body }),

  application_status: () => _request<ApplicationStatus>('GET', '/api/application-status'),
  make_measure: (connection_id?: number, require_distance = true) => _request<BasicMeasure>('GET',
    '/api/base_tps/make_measure' + (connection_id === undefined ? '' : `?connection_id=${encodeURIComponent(connection_id)}&require_distance=${require_distance}`)),
  preview_backsight: (setup_id: number, point_id: number, observation: BasicMeasure) =>
    _request<{ zerodir_rad: number; residual_plan_m: number; residual_v_rad: number }>(
      'POST', '/api/base_tps/orientation/backsight', {
        body: { setup_id: setup_id, backsight_point_id: point_id, hz_dir: observation.hz_dir,
          v_dir: observation.v_dir, s_dist: observation.s_dist },
      },
    ),
  preview_learn: (body: LearnPointRequest) => _request<LearnPreview>('POST', '/api/base_tps/learn/preview', { body }),
  preview_instrument_height: (setup_id: number, point_id: number) =>
    _request<{ setup_id: number; v_dir: number; instrument_height_m: number }>(
      'POST', '/api/base_tps/instrument_height', { body: { setup_id: setup_id, point_id: point_id } },
    ),
  confirm_learn: (body: LearnConfirmation) => _request('POST', '/api/base_tps/learn/confirm', { body }),
  posit_to: (body: PositToRequest) => _request<void>('POST', '/api/base_tps/posit_to', { body }),
  orientate_tps: (body: OrientationRequest) =>
    _request<OrientationResponse>('POST', '/api/base_tps/orientation', { body }),
  preprocess_tps_orientation: (body: OrientationRequest) =>
    _request<OrientationPreprocessing>('POST', '/api/base_tps/orientation/preprocess', { body }),
  /** Runs the selected sequence; `sequence` is a required query parameter. */
  make_cycle: (sequence_id: number, is_dry_run = false) =>
    _request<MeasurementRunResponse>('POST', `/api/measurements/run?sequence=${encodeURIComponent(sequence_id)}${is_dry_run ? '&dry_run=true' : ''}`),
  run_measurement: (body: MeasurementRunRequest, is_dry_run = false) =>
    _request<MeasurementRunResponse>('POST', is_dry_run ? '/api/measurements/run?dry_run=true' : '/api/measurements/run', { body }),

  core_sensors: () => _request<CoreSensors>('GET', '/api/core/sensors'),
  set_sensor_enabled: (kind: 'tps' | 'stream', sensor_id: number, enabled: boolean) =>
    _request<void>('POST', `/api/core/sensors/${kind}/${sensor_id}/enabled`, { body: { enabled } }),
  make_default_tps: (setup_id: number) => _request<void>('POST', `/api/core/tps/${setup_id}/default`),
  station_to_point: (body: { point_id: number; northing: number; easting: number; height: number }) =>
    _request<void>('POST', '/api/core/station/write-point', { body }),
  scheduler: () => _request<SequenceSchedule[]>('GET', '/api/scheduler'),
  scheduler_state: () => _request<SchedulerState>('GET', '/api/scheduler/state'),
  set_scheduler_armed: (armed: boolean) =>
    _request<{ armed: boolean }>('PUT', '/api/scheduler/state', { body: { armed } }),
  sensor_channels: (sensor_id: number) => _request<{ names: string[] }>('GET', `/api/sensors/${sensor_id}/channels`),
  save_sensor_channels: (sensor_id: number, names: string[]) =>
    _request<{ names: string[] }>('PUT', `/api/sensors/${sensor_id}/channels`, { body: { names } }),
  sensor_readings: (sensor_id: number, before?: number) =>
    _request<{ id: number; measured_at: string; values: Record<string, number> }[]>(
      'GET', `/api/sensors/${sensor_id}/readings${before === undefined ? '' : `?before=${before}`}`,
    ),
  read_sensor: (sensor_id: number) => _request<{ values: Record<string, number> }>('POST', `/api/sensors/${sensor_id}/read`),
  cycle_progress: () => _request<CycleProgress>('GET', '/api/measurements/progress'),
  cycle_control: (action: 'pause' | 'resume' | 'skip' | 'cancel' | 'retry') =>
    _request<CycleProgress>('POST', `/api/measurements/control/${action}`),
  instrument_info: (connection_id: number) =>
    _request<InstrumentInfo>('POST', '/api/base_tps/instrument_info', { body: { connection_id: connection_id } }),
  test_tps_connection: (connection_id: number, unlock = false) =>
    _request<{ ok: boolean }>('POST', `/api/base_tps/connections/${connection_id}/test${unlock ? '?unlock=true' : ''}`),
  test_tps_motion: (connection_id: number) =>
    _request<Pick<BasicMeasure, 'hz_dir' | 'v_dir' | 's_dist'>>('POST', `/api/base_tps/connections/${connection_id}/motion-test`),
  disconnect_tps: (connection_id: number) =>
    _request<void>('POST', `/api/base_tps/connections/${connection_id}/disconnect`),
}

export { _request as raw_request }
