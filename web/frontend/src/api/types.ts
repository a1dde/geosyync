/** Shapes returned by the backend API. Kept in step with its OpenAPI schema. */

export type Point = {
  id: number
  name: string
  base_name: number
  prefix: string | null
  postfix: string | null
  init_northing: number
  init_easting: number
  init_height: number
  m_in: number | null
  m_ie: number | null
  m_iH: number | null
  reflector_const: number
  hv: number
  create_cycle: number
  decrease_cycle: number | null
  status: number
  reclaimed_to: number | null
}

export type PointCurrent = {
  northing: number
  easting: number
  height: number
  cycle_id: number
  measured_at: string
}

/** Body of `POST /api/points/`: every column the database needs to accept a point. */
export type PointWrite = {
  base_name: number
  prefix: string | null
  postfix: string | null
  init_northing: number
  init_easting: number
  init_height: number
  m_in: number | null
  m_ie: number | null
  m_iH: number | null
  reflector_const: number
  hv: number
  create_cycle: number
  status: number
  reclaimed_to: number | null
}

/** Body of `PUT /api/points/{id}`: only the keys sent are written. */
export type PointPatch = Partial<PointWrite> & { decrease_cycle?: number | null }

export type PointStatus = {
  id: number
  name: string
}

export type Group = {
  id: number
  name: string
}

export type GroupWrite = { name: string; add_ids?: number[]; remove_ids?: number[] }

export type Sensor = {
  id: number
  name: string
  /** Values one reading carries; the observation contract is a table this wide. */
  cols_per_obs: number
  point: number
  connection: number
  driver_key: string | null
}

export type SensorWrite = {
  name: string
  cols_per_obs: number
  point: number
  connection: number
  driver_key: string | null
}

export type SensorCreate = SensorWrite & { channel_names?: string[] }

export type SensorPatch = Partial<SensorWrite>

export type SensorDriver = {
  key: string
  name: string
  sensor_type: string
  description: string
  observations: string[]
  readings?: Record<string, Record<string, string>>
  link_modes?: string[]
  serial_baud?: number | null
  bus_address?: number | null
  campbell?: {
    table: string
    pakbus_dest_node: number
    fields: Record<string, { column: string; unit?: string }>
  } | null
  default_observation: string | null
}

export type SensorTestResult = {
  ok: boolean
  detail: string
  kind: string
}

export type PointGroup = {
  point: number
  group: number
}

export type Connection = {
  id: number
  name: string
  serial_port: string | null
  baud: number
  bus_address: number | null
  link_mode: string
  enabled: number
  initialize_on_start: number
  tcp_host: string | null
  tcp_port: number | null
  config_json?: Record<string, unknown> | null
}

export type ConnectionWrite = {
  name: string
  serial_port: string | null
  baud: number
  bus_address: number | null
  link_mode: string
  enabled: number
  initialize_on_start?: number
  tcp_host: string | null
  tcp_port: number | null
  config_json: Record<string, unknown> | null
}

export type ConnectionPatch = Partial<ConnectionWrite>

/** Result of a serial port scan for a GeoCOM total station. */
export type TpsAutodetect = {
  ports: string[]
  baud: number | null
  tried_ports: string[]
  tried_bauds: number[]
  skipped_ports: string[]
  already_open: boolean
  log: string[]
}

/** The most recently recorded setup for each total-station connection. */
export type TpsStation = {
  id: number
  northing: number
  easting: number
  height: number
  mn?: number
  me?: number
  mH?: number
  zerodir: number | null
  hi: number
  pts_id: number
  cycle: number
  connection: number
  setup_pnt: { name: string }
}

export type TpsSetupWrite = {
  northing: number
  easting: number
  height: number
  mn: number
  me: number
  mH: number
  zerodir: number | null
  hi: number
  n_tilt: number | null
  e_tilt: number | null
  pts_id: number
  cycle: number
  connection: number
}

export type TpsSetupPatch = Partial<TpsSetupWrite>

/** One raw total-station observation stored in a measurement cycle. */
export type TpsMeasurementWrite = {
  hz_dir: number
  s_dist: number
  v_dir: number
  cycle_id: number
  setup_id: number
  point_id: number
}

export type TpsMeasurement = TpsMeasurementWrite & { id: number }

export type CycleSequence = {
  id: number
  name: string
  /** Repetition interval in seconds. */
  period_seconds: number
  start_datetime: string
  end_datetime: string | null
  enabled: number
  continuously: number
  method: number
}

export type CycleSequenceWrite = {
  setup_id?: number

  add_ids?: number[]
  remove_ids?: number[]
  name: string
  /** Repetition interval in seconds. */
  period_seconds: number
  start_time?: string
  start_datetime?: string
  end_datetime?: string | null
  enabled: number
  continuously: number
  method: number
}

export type CycleSequencePatch = Partial<CycleSequenceWrite>

export type Method = {
  id: number
  name: string
}

export type MeasurementCycle = {
  id: number
  date: string
}

export type ServiceVersion = {
  version: string
  environment: string
  instance_id: string
  current_revision: string | null
  head_revision: string | null
}

export type Readiness = {
  ready: boolean
  database_connected: boolean
  current_revision: string | null
  head_revision: string | null
  error: string | null
}

export type ApplicationStatus = {
  reachable: boolean
  detail: Record<string, unknown>
}

export type BasicMeasure = {
  point_id: number | null
  hz_dir: number
  s_dist: number
  v_dir: number
}

export type LearnPointRequest = {
  point_id: number
  setup_id: number
  cycle_id: number
}

export type LearnPreview = {
  target: LearnPointRequest
  observation: Omit<BasicMeasure, 'point_id'>
  displacement: Displacement
  initial_coordinates: Pick<Point, 'init_northing' | 'init_easting' | 'init_height'>
  updates_null: boolean
}

export type LearnConfirmation = {
  preview: LearnPreview
  accept_as_null: boolean
}

export type PositToRequest = {
  point_id: number
  setup_id: number
}

export type OrientationPoint = {
  id: number
  name: string
  init_northing: number
  init_easting: number
  init_height: number
  reflector_const: number
  hv: number
  status: number
}

export type OrientationMeasurement = {
  hz_dir: number
  s_dist: number
  v_dir: number
  setup_id: number
  point_id: number
}

export type OrientationSetup = {
  id: number
  northing: number
  easting: number
  height: number
  mn?: number | null
  me?: number | null
  mH?: number | null
  zerodir?: number | null
  hi: number
  n_tilt?: number | null
  e_tilt?: number | null
  pts_id: number
  cycle: number
  connection: number
}

export type OrientationRequest = {
  setup: OrientationSetup
  points: OrientationPoint[]
  measurements: OrientationMeasurement[]
}

export type OrientationResidual = {
  point_id: number
  v_hz_rad: number
  v_v_rad: number
  v_dist_m: number
}

export type OrientationPreprocessing = {
  northing: number
  easting: number
  height: number
  ambiguous_geometry: boolean
  selected_by_approximate_station: boolean
  alternative_positions: [number, number][]
  note: string | null
}

export type OrientationResponse = {
  setup_id: number
  setup: OrientationSetup
  preprocessing: OrientationPreprocessing
  sigma0: number
  dof: number
  iterations: number
  residuals: OrientationResidual[]
  covariance_neh: number[][] | null
  warnings: string[]
}

export type MeasurementRunRequest = {
  connection_id: number
  setup_id: number
  point_ids: number[]
}

export type MeasurementRunResponse = {
  status: string
  cycle_id: number | null
  measured_points: number
  message: string
  dry_run: boolean
  failed: string[]
  skipped: string[]
}

export type Displacement = {
  northing: number
  easting: number
  height: number
  mn: number
  me: number
  mH: number
  n_disp: number
  e_disp: number
  H_disp: number
}

export type MeasuredPoint = {
  measurement_id: number
  point_id: number
  point_name: string
  hz_dir: number
  s_dist: number
  v_dir: number
  displacement: Displacement | null
}

export type MeasurementCycleDetail = {
  cycle_id: number
  date: string
  setup: Record<string, unknown> | null
  measurements: MeasuredPoint[]
  meteo_observation_id: number | null
}

export type AlignmentRequest = {
  cycle_id: number
  end_a: number
  end_b: number
  tol_mm?: number | null
  alpha?: number
  baseline_cycle_id?: number | null
}

export type AlignmentPoint = {
  point_id: number
  name: string
  station_m: number
  offset_m: number
  sigma_m: number
  /** |offset| / sigma; null when sigma is zero and the offset is not. */
  u: number | null
  p_value: number
  significant: boolean
  out_of_tolerance: boolean
}

export type AlignmentChange = {
  point_id: number
  name: string
  dq_m: number
  sigma_m: number
  u: number | null
  p_value: number
  significant: boolean
}

export type AlignmentResponse = {
  cycle_id: number
  baseline_cycle_id: number | null
  end_a: number
  end_b: number
  length_m: number
  tol_m: number | null
  alpha: number
  /** σ of every offset comes from the full covariance of the adjusted network. */
  full_covariance: boolean
  sigma0: number
  dof: number
  max_abs_offset_m: number
  n_significant: number
  n_out_of_tolerance: number
  points: AlignmentPoint[]
  changes: AlignmentChange[] | null
  warnings: string[]
}

/** Query options every list endpoint of the backend understands. */
export type ListQuery = {
  search?: string
  skip?: number
  limit?: number
  order_by?: string
  descending?: boolean
  /** Equality filters, written as `column:value` by the backend contract. */
  where?: string[]
}

/** Body of `POST /api/points/{id}/relay`: name of the replacement point. */
export type RelayRequest = {
  base_name: number
  prefix: string | null
  postfix: string | null
}

/** `GET /api/core/sensors`: catalogue state kept by the Qt-free sensor services. */
export type CoreTps = {
  id: number
  name: string
  enabled: boolean
  is_default: boolean
}

export type CoreStreamSensor = {
  id: number
  name: string
  enabled: boolean
  connection_id: number
}

export type CoreSensors = { tps: CoreTps[]; stream: CoreStreamSensor[] }

/** `GET /api/scheduler`: last and next automatic run of a sequence. */
export type SequenceSchedule = {
  setup_id?: number | null
  station_label?: string | null
  run_failed?: boolean
  sequence_id: number
  enabled: boolean
  period_seconds: number
  last_run: string | null
  last_run_is_estimate: boolean
  next_run: string | null
}

export type SchedulerState = {
  armed: boolean
  active_sequence_id: number | null
  queued_sequence_ids: number[]
  next_run: string | null
}

/** `POST /api/base_tps/instrument_info`: GeoMoS Instrument Information rows. */
export type InstrumentInfo = {
  ok: boolean
  fields: { name: string; value: string; verified: boolean }[]
}

/** `GET /api/measurements/progress`: the cycle running on the application API. */
export type CycleProgress = {
  running: boolean
  total: number
  done: number
  current: string
  paused: boolean
  failed: string[]
  skipped: string[]
  retry_requested: boolean
  cancel_requested: boolean
}
