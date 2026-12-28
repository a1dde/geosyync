/** Shared Field_Node API contracts. Kept separate from transport implementation. */
export type StationConfigSection = 'station' | 'connection' | 'wifi' | 'devices' | 'points' | 'setups' | 'cycles'

export type KolidaCommand =
  | { action: 'kolida_step'; direction: 'left' | 'right' | 'up' | 'down'; step_deg: number }
  | { action: 'kolida_atr' | 'kolida_distance' | 'kolida_park' | 'kolida_stop' }

export type StationCommandAction =
  | KolidaCommand['action'] | 'reset_pending'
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
