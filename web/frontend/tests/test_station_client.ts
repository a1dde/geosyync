import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  verify_kolida_device,
  clear_station_connection,
  discover_local_stations,
  discover_station,
  load_station_connection,
  learn_station_point,
  measure_station_point,
  patch_station_cycle,
  download_station_export,
  read_station_logs,
  read_station_recent_data,
  read_station_config_section,
  run_station_command,
  patch_station_config,
  create_station_device_config,
  create_station_config_entry,
  delete_station_config_entry,
  read_station_config_references,
  read_station_cycles,
  read_station_devices,
  read_station_discovered_devices,
  read_station_points,
  read_station_setups,
  read_station_status,
  read_station_sensor_drivers,
  read_station_device_drivers,
  aim_station_telescope,
  reset_station_telescope_pending,
  activate_station_telescope,
  park_station_telescope,
  choose_default_tps_device,
  run_station_cycle,
  save_station_connection,
  station_request,
  StationApiError,
  type StationConnection,
} from '@/api/station_client'

const CONNECTION: StationConnection = {
  base_url: 'http://192.168.77.1:8766',
  token: 'station-token',
}
const SAME_ORIGIN_CONNECTION: StationConnection = {
  base_url: `${window.location.origin}/station`,
  token: 'station-token',
}

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

beforeEach(() => {
  sessionStorage.clear()
  window.GeosyncStationBridge = undefined
  window.__geosyncStationResponse = undefined
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  sessionStorage.clear()
  window.GeosyncStationBridge = undefined
  window.__geosyncStationResponse = undefined
})

describe('station API client', () => {
  it('stores only the station address and never persists the Bearer token', () => {
    save_station_connection(CONNECTION)

    expect(load_station_connection()).toEqual({ base_url: CONNECTION.base_url, api_base_url: undefined, token: '' })
    expect(sessionStorage.getItem('geosync.station_connection')).not.toContain(CONNECTION.token)
    expect(localStorage.length).toBe(0)
    clear_station_connection()
    expect(load_station_connection()).toEqual({ base_url: '', token: '' })
  })

  it('uses a same-origin API URL and bearer token for an authenticated request', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ station_id: 'station-1' }))
    vi.stubGlobal('fetch', fetch_mock)

    await read_station_status(SAME_ORIGIN_CONNECTION)

    expect(fetch_mock).toHaveBeenCalledWith(
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1/status`,
      expect.objectContaining({
      method: 'GET',
      headers: expect.objectContaining({ Authorization: 'Bearer station-token' }),
      }),
    )
  })

  it('loads the sensor driver catalog from Field_Node with Bearer authorization', async () => {
    const drivers = [{
      key: 'inclinometer/nivel210', name: 'Leica Nivel210', sensor_type: 'inclinometer',
      description: 'Dual-axis inclinometer', observations: ['getXYTemperature'],
      readings: { getXYTemperature: { x: 'mrad', y: 'mrad' } },
      link_modes: ['rs232'], serial_baud: 9600, bus_address: null,
      default_observation: 'getXYTemperature',
    }]
    const fetch_mock = vi.fn().mockResolvedValue(respond(drivers))
    vi.stubGlobal('fetch', fetch_mock)

    await expect(read_station_sensor_drivers(SAME_ORIGIN_CONNECTION)).resolves.toEqual(drivers)
    expect(fetch_mock.mock.calls[0]![0]).toBe(
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1/sensors/drivers`,
    )
    expect(fetch_mock.mock.calls[0]![1].headers.Authorization).toBe('Bearer station-token')
  })

  it('loads the unified device driver catalog including the TPS driver', async () => {
    const drivers = [
      { key: 'geotech/izmerkon_dh33', name: 'Izmerkon DH33', device_kind: 'sensor',
        sensor_type: 'piezometer', description: 'Modbus sensor', observations: ['read'],
        link_modes: ['rs232'] },
      { key: 'geocom', name: 'GeoCOM', device_kind: 'tps', sensor_type: 'totalstation',
        description: 'Leica GeoCOM', observations: ['getValues'], link_modes: ['rs232', 'tcp'] },
    ]
    const fetch_mock = vi.fn().mockResolvedValue(respond(drivers))
    vi.stubGlobal('fetch', fetch_mock)
    await expect(read_station_device_drivers(SAME_ORIGIN_CONNECTION)).resolves.toEqual(drivers)
    expect(fetch_mock.mock.calls[0]![0]).toBe(`${SAME_ORIGIN_CONNECTION.base_url}/api/v1/devices/drivers`)
    expect(fetch_mock.mock.calls[0]![1].headers.Authorization).toBe('Bearer station-token')
  })

  it('preserves explicit driver capabilities from Field_Node without inferring support', async () => {
    const drivers = [{ key: 'geocom', name: 'GeoCOM', device_kind: 'tps', sensor_type: 'totalstation',
      description: 'Leica GeoCOM', observations: [], link_modes: ['rs232'],
      capabilities: { supports_activation: true, supports_auto_activation: true, supports_parking: true, supports_aiming: true },
      supports_activation: true, supports_auto_activation: true, supports_parking: true, supports_aiming: true },
      { key: 'future-driver', name: 'Future', device_kind: 'tps', sensor_type: 'totalstation',
        description: '', observations: [], link_modes: [], capabilities: {} }]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(drivers)))
    const result = await read_station_device_drivers(SAME_ORIGIN_CONNECTION)
    expect(result[0]?.capabilities?.supports_aiming).toBe(true)
    expect(result[0]?.supports_auto_activation).toBe(true)
    expect(result[1]?.capabilities).toEqual({})
    expect(result[1]?.supports_aiming).toBeUndefined()
  })

  it('routes park and aim operations through the Android bridge to the exact Field_Node TPS endpoints', async () => {
    const request = vi.fn((request_id: string, _base_url: string, _token: string,
      method: string, path: string, body: string) => {
      const response = path.endsWith('/park')
        ? { ok: true, result: { ok: true, parked_downward: true } }
        : { ok: true, result: { ok: true, verified: true } }
      window.__geosyncStationResponse?.(request_id, 200, JSON.stringify(response))
      expect(method).toBe('POST')
      if (path.endsWith('/aim')) {
        expect(JSON.parse(body)).toEqual({ horizontal_delta_deg: -0.5, vertical_delta_deg: 0 })
      } else {
        expect(body).toBe('')
      }
    })
    window.GeosyncStationBridge = { request, discover: vi.fn(), download: vi.fn() }

    await park_station_telescope(SAME_ORIGIN_CONNECTION, 'kolida-01')
    await aim_station_telescope(SAME_ORIGIN_CONNECTION, 'kolida-01', -0.5, 0)

    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls.map((call) => call[3])).toEqual(['POST', 'POST'])
    expect(request.mock.calls.map((call) => call[4])).toEqual([
      '/tps/kolida-01/park', '/tps/kolida-01/aim',
    ])
    expect(request.mock.calls.every((call) => call[1] === `${SAME_ORIGIN_CONNECTION.base_url}/api/v1`)).toBe(true)
  })

  it('chooses a unique Kolida device instead of the first enabled COM device', () => {
    const devices = [
      { id: 'leica-auto-COM3', kind: 'leica', name: 'Auto COM3', enabled: true, driver: 'geocom' },
      { id: 'kolida-01', kind: 'tps', name: 'Kolida KTS-591', enabled: true, driver: 'kolida_kts591' },
    ]
    expect(choose_default_tps_device(devices)).toBe('kolida-01')
    expect(choose_default_tps_device(devices, 'leica-auto-COM3')).toBe('leica-auto-COM3')
    expect(choose_default_tps_device([
      ...devices, { ...devices[1]!, id: 'kolida-02' },
    ])).toBe('')
  })

  it('sends exactly one bounded relative positioning request per aim call', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ ok: true, result: { ok: true, verified: true } }))
    vi.stubGlobal('fetch', fetch_mock)
    await aim_station_telescope(SAME_ORIGIN_CONNECTION, 'leica-01', 0.25, 0)
    expect(fetch_mock).toHaveBeenCalledTimes(1)
    expect(fetch_mock.mock.calls[0]?.[0]).toBe(`${SAME_ORIGIN_CONNECTION.base_url}/api/v1/tps/leica-01/aim`)
    expect(JSON.parse(String(fetch_mock.mock.calls[0]?.[1]?.body))).toEqual({ horizontal_delta_deg: 0.25, vertical_delta_deg: 0 })
  })

  it('keeps auto_activate as an explicit boolean and excludes unrelated device secrets', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond([{
      id: 'leica-01', kind: 'tps', name: 'Leica', enabled: true, driver: 'geocom',
      options: { auto_activate: false, protocol_profile: 'auto', api_token: 'must-not-reach-ui' },
    }]))
    vi.stubGlobal('fetch', fetch_mock)
    await expect(read_station_devices(SAME_ORIGIN_CONNECTION)).resolves.toEqual([{
      id: 'leica-01', kind: 'tps', name: 'Leica', enabled: true, driver: 'geocom',
      options: { auto_activate: false, protocol_profile: 'auto' },
    }])
  })

  it('allows only the existing activation, parking and one-step aiming POST routes', async () => {
    const fetch_mock = vi.fn().mockImplementation(async () => respond({ ok: true, result: { ok: true, verified: true, parked_downward: true } }))
    vi.stubGlobal('fetch', fetch_mock)
    await activate_station_telescope(SAME_ORIGIN_CONNECTION, 'leica-01')
    await park_station_telescope(SAME_ORIGIN_CONNECTION, 'leica-01')
    await aim_station_telescope(SAME_ORIGIN_CONNECTION, 'leica-01', 0.1, 0)
    expect(fetch_mock).toHaveBeenCalledTimes(3)
    expect(fetch_mock.mock.calls.map(call => call[0])).toEqual([
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1/tps/leica-01/activate`,
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1/tps/leica-01/park`,
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1/tps/leica-01/aim`,
    ])
    expect(fetch_mock.mock.calls.every(call => call[1]?.method === 'POST')).toBe(true)
  })

  it('rejects a sub-minimum movement step before sending an HTTP request', async () => {
    const fetch_mock = vi.fn()
    vi.stubGlobal('fetch', fetch_mock)
    await expect(aim_station_telescope(SAME_ORIGIN_CONNECTION, 'leica-01', 0.0001, 0))
      .rejects.toThrow('Недопустимый шаг управления тахеометром.')
    expect(fetch_mock).not.toHaveBeenCalled()
  })

  it('sends Bearer credentials when resolving station identity', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({
      station_id: 'station-1',
      api_base_url: `${SAME_ORIGIN_CONNECTION.base_url}/api/v1`,
    }))
    vi.stubGlobal('fetch', fetch_mock)

    await discover_station(SAME_ORIGIN_CONNECTION)

    expect(fetch_mock.mock.calls[0]![1].headers).toEqual({
      Accept: 'application/json', Authorization: 'Bearer station-token',
    })
    expect(fetch_mock.mock.calls[0]![0]).toBe(
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1/discovery`,
    )
  })

  it('uses the Android bridge for station API requests', async () => {
    const request = vi.fn((request_id: string) => {
      window.__geosyncStationResponse?.(
        request_id,
        200,
        JSON.stringify({ station_id: 'station-1' }),
      )
    })
    window.GeosyncStationBridge = { request, discover: vi.fn(), download: vi.fn() }

    const result = await read_station_status(SAME_ORIGIN_CONNECTION)

    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/^station-\d+$/),
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1`,
      CONNECTION.token,
      'GET',
      '/status',
      '',
    )
    expect(result).toEqual({ station_id: 'station-1' })
  })

  it('rejects unsupported routes and invalid cycle identifiers before sending', async () => {
    const fetch_mock = vi.fn()
    vi.stubGlobal('fetch', fetch_mock)

    await expect(station_request(CONNECTION, '/api/v1/command')).rejects.toThrow(
      'Этот маршрут станции не разрешён клиентом.',
    )
    await expect(station_request(SAME_ORIGIN_CONNECTION, '/api/v1/command', {
      method: 'POST', body: { action: 'restart', payload: {} },
    })).rejects.toThrow('Этот маршрут станции не разрешён клиентом.')
    await expect(run_station_cycle(CONNECTION, '../status')).rejects.toThrow(
      'Идентификатор цикла содержит неподдерживаемые символы.',
    )
    expect(fetch_mock).not.toHaveBeenCalled()
  })

  it('allows only the catalog and discovered-device read routes', async () => {
    const fetch_mock = vi.fn().mockImplementation(() => Promise.resolve(respond([])))
    vi.stubGlobal('fetch', fetch_mock)

    for (const path of [
      '/api/v1/config/devices',
      '/api/v1/config/points',
      '/api/v1/config/setups',
      '/api/v1/devices/discovered',
    ]) {
      await station_request(SAME_ORIGIN_CONNECTION, path)
    }

    await expect(station_request(SAME_ORIGIN_CONNECTION, '/api/v1/config')).rejects.toThrow(
      'Этот маршрут станции не разрешён клиентом.',
    )
    expect(fetch_mock).toHaveBeenCalledTimes(4)
  })

  it('loads safe device fields and keeps the separate point and setup catalogs', async () => {
    const fetch_mock = vi.fn()
      .mockResolvedValueOnce(respond([{
        id: 'tps-01',
        kind: 'tps',
        name: 'Тахеометр',
        enabled: true,
        driver: 'geocom',
        connection: { host: '192.168.1.20', password: 'must-not-reach-ui' },
        options: { api_token: 'must-not-reach-ui' },
      }]))
      .mockResolvedValueOnce(respond([{
        id: 'P-001',
        name: 'Пункт',
        northing: 10,
        easting: 20,
        lens_shift_mm: 0,
      }]))
      .mockResolvedValueOnce(respond({
        'setup-01': { name: 'Основная', northing: 30, easting: 40 },
      }))
      .mockResolvedValueOnce(respond({
        started: true,
        interval_seconds: 20,
        known_ports: ['/dev/ttyUSB0'],
        detected: {
          '/dev/ttyUSB1': {
            device_id: 'leica-auto-ttyUSB1',
            port: '/dev/ttyUSB1',
            baud: 115200,
            registered: true,
            connection: { password: 'must-not-reach-ui' },
          },
        },
        last_scan: '2026-07-14T12:00:00+00:00',
      }))
    vi.stubGlobal('fetch', fetch_mock)

    await expect(read_station_devices(SAME_ORIGIN_CONNECTION)).resolves.toEqual([{
      id: 'tps-01',
      kind: 'tps',
      name: 'Тахеометр',
      enabled: true,
      driver: 'geocom',
    }])
    await expect(read_station_points(SAME_ORIGIN_CONNECTION)).resolves.toEqual([
      { id: 'P-001', name: 'Пункт', northing: 10, easting: 20, lens_shift_mm: 0 },
    ])
    await expect(read_station_setups(SAME_ORIGIN_CONNECTION)).resolves.toEqual([
      { name: 'Основная', northing: 30, easting: 40, id: 'setup-01' },
    ])
    await expect(read_station_discovered_devices(SAME_ORIGIN_CONNECTION)).resolves.toEqual(
      {
        started: true,
        interval_seconds: 20,
        known_ports: ['/dev/ttyUSB0'],
        detected: [{
          device_id: 'leica-auto-ttyUSB1',
          port: '/dev/ttyUSB1',
          baud: 115200,
          registered: true,
        }],
        last_scan: '2026-07-14T12:00:00+00:00',
      },
    )

    expect(fetch_mock).toHaveBeenCalledTimes(4)
  })

  it('surfaces station authorization failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond({ detail: 'unauthorized' }, 401)))

    await expect(read_station_status(SAME_ORIGIN_CONNECTION)).rejects.toMatchObject({
      name: 'StationApiError',
      status: 401,
      message: 'unauthorized',
    } satisfies Partial<StationApiError>)
  })

  it('normalizes legacy Field_Node cycles using the station dataclass defaults', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond([
      {
        id: 'cycle-01',
        name: 'Hourly observations',
        interval_seconds: 3600,
        enabled: true,
        device_id: 'leica-01',
        point_ids: ['P-001', 'P-002'],
        face_mode: 'per_point_two_face',
        setup_id: 'setup-01',
      },
    ])))

    await expect(read_station_cycles(SAME_ORIGIN_CONNECTION)).resolves.toEqual([{
      id: 'cycle-01',
      name: 'Hourly observations',
      interval_seconds: 3600,
      enabled: true,
      device_id: 'leica-01',
      point_ids: ['P-001', 'P-002'],
      face_mode: 'per_point_two_face',
      setup_id: 'setup-01',
      cycle_type: 'leica',
      sensor_ids: [],
      schedule: { enabled: false },
    }])
  })

  it('normalizes missing optional fields for sensor cycles and retains explicit schedules', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond([
      {
        id: 'cycle-sensors',
        name: 'Meteorological observation',
        interval_seconds: 300,
        cycle_type: 'sensors',
        sensor_ids: ['meteo-dtm-01'],
        schedule: { enabled: true, start_time: '02:00', end_time: '06:00' },
      },
    ])))

    await expect(read_station_cycles(SAME_ORIGIN_CONNECTION)).resolves.toEqual([{
      id: 'cycle-sensors',
      name: 'Meteorological observation',
      interval_seconds: 300,
      cycle_type: 'sensors',
      enabled: true,
      point_ids: [],
      sensor_ids: ['meteo-dtm-01'],
      schedule: { enabled: true, start_time: '02:00', end_time: '06:00' },
    }])
  })

  it('still rejects malformed cycles returned by the station', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond([
      { id: 7, name: 'Invalid', interval_seconds: 60 },
    ])))

    await expect(read_station_cycles(SAME_ORIGIN_CONNECTION)).rejects.toThrow(
      'Станция вернула цикл, не соответствующий контракту Field_Node.',
    )
  })

  it('sends Learn and Measure single through authenticated station HTTP routes', async () => {
    const fetch_mock = vi.fn().mockImplementation(async () =>
      respond({ ok: true, result: { ok: true } }),
    )
    vi.stubGlobal('fetch', fetch_mock)

    await learn_station_point(SAME_ORIGIN_CONNECTION, 'tps-01', {
      point_id: 'P-001', setup_id: 'setup-01', face_mode: 'face_i', use_atr: true,
    })
    await measure_station_point(SAME_ORIGIN_CONNECTION, 'tps-01', {
      point_ids: ['P-001'], setup_id: 'setup-01', face_mode: 'per_point_two_face',
      use_atr: true, allow_single_face: true,
    })

    expect(fetch_mock.mock.calls[0]![1]).toMatchObject({ method: 'POST' })
    expect(fetch_mock.mock.calls[0]![0]).toBe(`${SAME_ORIGIN_CONNECTION.base_url}/api/v1/tps/tps-01/learn`)
    expect(JSON.parse(fetch_mock.mock.calls[0]![1].body)).toMatchObject({ point_id: 'P-001' })
    expect(fetch_mock.mock.calls[1]![0]).toBe(`${SAME_ORIGIN_CONNECTION.base_url}/api/v1/tps/tps-01/measure`)
    expect(JSON.parse(fetch_mock.mock.calls[1]![1].body)).toMatchObject({ point_ids: ['P-001'] })
  })

  it('rejects unsafe instrument identifiers before making a request', async () => {
    const fetch_mock = vi.fn()
    vi.stubGlobal('fetch', fetch_mock)
    await expect(learn_station_point(SAME_ORIGIN_CONNECTION, '../other', {
      point_id: 'P-001', face_mode: 'face_i', use_atr: true,
    })).rejects.toThrow('ID тахеометра содержит неподдерживаемые символы.')
    expect(fetch_mock).not.toHaveBeenCalled()
  })

  it('patches cycle configuration through the authenticated command endpoint', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ ok: true, result: { updated: true } }))
    vi.stubGlobal('fetch', fetch_mock)
    await patch_station_cycle(SAME_ORIGIN_CONNECTION, 'cycle-01', {
      schedule: { enabled: true, start_time: '02:00', end_time: '06:00' },
    })
    expect(fetch_mock.mock.calls[0]![0]).toBe(`${SAME_ORIGIN_CONNECTION.base_url}/api/v1/command`)
    expect(fetch_mock.mock.calls[0]![1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(fetch_mock.mock.calls[0]![1].body)).toMatchObject({
      action: 'patch_config',
      payload: { section: 'cycles', item_id: 'cycle-01', patch: { schedule: { enabled: true } } },
    })
  })

  it('starts an authenticated native download for the full station data archive', async () => {
    const download = vi.fn((request_id: string) => {
      window.__geosyncStationResponse?.(request_id, 200, JSON.stringify({ message: 'download queued', download_id: 42 }))
    })
    const downloadStatus = vi.fn((request_id: string) => {
      window.__geosyncStationResponse?.(request_id, 200, JSON.stringify({ state: 'successful', local_uri: 'content://downloads/42' }))
    })
    window.GeosyncStationBridge = { request: vi.fn(), discover: vi.fn(), download, downloadStatus }
    await expect(download_station_export(SAME_ORIGIN_CONNECTION)).resolves.toContain('Архив успешно скачан.')
    expect(download).toHaveBeenCalledWith(
      expect.stringMatching(/^station-\d+$/),
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1`,
      'station-token',
      '/data/export',
    )
  })

  it('supports bounded recent-data queries with an optional kind filter', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ count: 0, records: [] }))
    vi.stubGlobal('fetch', fetch_mock)
    await read_station_recent_data(SAME_ORIGIN_CONNECTION, 250, 'tps_observation')
    expect(fetch_mock.mock.calls[0]![0]).toBe(
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1/data/recent?limit=250&kind=tps_observation`,
    )
  })

  it('loads every editable station configuration section over the station API', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ station_name: 'Field station' }))
    vi.stubGlobal('fetch', fetch_mock)
    await read_station_config_section(SAME_ORIGIN_CONNECTION, 'station')
    expect(fetch_mock.mock.calls[0]![0]).toBe(`${SAME_ORIGIN_CONNECTION.base_url}/api/v1/config/station`)
  })

  it('allows the Control Desk station command set but rejects arbitrary commands', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ ok: true, result: { configured: [] } }))
    vi.stubGlobal('fetch', fetch_mock)
    await run_station_command(SAME_ORIGIN_CONNECTION, 'queue')
    expect(JSON.parse(fetch_mock.mock.calls[0]![1].body)).toEqual({ action: 'queue', payload: {} })
    await expect(station_request(SAME_ORIGIN_CONNECTION, '/api/v1/command', {
      method: 'POST', body: { action: 'exec', payload: { command: 'rm -rf /' } },
    })).rejects.toThrow('Этот маршрут станции не разрешён клиентом.')
  })

  it('allows manual device creation and posts the device config to Field_Node', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ ok: true, result: {
      updated: true, created: true, device_id: 'sensor-manual', setup_id: 'sensor-manual', setup_created: true,
    } }))
    vi.stubGlobal('fetch', fetch_mock)
    const device = { id: 'sensor-manual', kind: 'sensor', name: 'Manual sensor', enabled: false,
      driver: 'inclinometer/nivel210', connection: { type: 'serial', serial_port: '/dev/ttyUSB0', baud: 9600 },
      options: { point_id: 'P-1' } }
    await create_station_device_config(SAME_ORIGIN_CONNECTION, device)
    expect(fetch_mock.mock.calls[0]![0]).toBe(
      `${SAME_ORIGIN_CONNECTION.base_url}/api/v1/devices/sensor-manual/config`,
    )
    expect(fetch_mock.mock.calls[0]![1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(fetch_mock.mock.calls[0]![1].body)).toEqual(device)
  })

  it('creates a configuration entry through the restricted command contract on Android bridge', async () => {
    const entry = { id: 'cycle-android', name: 'Android cycle', cycle_type: 'leica', enabled: true }
    const request = vi.fn((request_id: string, _base: string, _token: string, method: string, path: string, body: string) => {
      expect(method).toBe('POST')
      expect(path).toBe('/command')
      expect(JSON.parse(body)).toEqual({ action: 'add_config_entry', payload: { section: 'cycles', entry } })
      window.__geosyncStationResponse?.(request_id, 200, JSON.stringify({ ok: true, result: { created: true } }))
    })
    window.GeosyncStationBridge = { request, discover: vi.fn(), download: vi.fn() }

    await create_station_config_entry(CONNECTION, 'cycles', entry)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('loads device dependency previews through the restricted Android command contract', async () => {
    const request = vi.fn((request_id: string, _base: string, _token: string, method: string, path: string, body: string) => {
      expect(method).toBe('POST')
      expect(path).toBe('/command')
      expect(JSON.parse(body)).toEqual({ action: 'get_config_references', payload: { section: 'devices', item_id: 'tps-01' } })
      window.__geosyncStationResponse?.(request_id, 200, JSON.stringify({ ok: true, result: {
        section: 'devices', id: 'tps-01', references: [{ type: 'setup', id: 'tps-01', name: 'TPS setup' }], cycles_to_remove: [],
      } }))
    })
    window.GeosyncStationBridge = { request, discover: vi.fn(), download: vi.fn() }
    const result = await read_station_config_references(CONNECTION, 'devices', 'tps-01')
    expect(result.references[0]?.name).toBe('TPS setup')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('loads device dependency previews through the HTTP references endpoint', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({
      section: 'devices', id: 'tps-01', references: [], cycles_to_remove: [],
    }))
    vi.stubGlobal('fetch', fetch_mock)
    await read_station_config_references(SAME_ORIGIN_CONNECTION, 'devices', 'tps-01')
    expect(fetch_mock.mock.calls[0]![0]).toBe(`${SAME_ORIGIN_CONNECTION.base_url}/api/v1/config/devices/tps-01/references`)
    expect(fetch_mock.mock.calls[0]![1]).toMatchObject({ method: 'GET' })
  })

  it('allows device reference reads and device deletion through the Android bridge', async () => {
    const request = vi.fn((request_id: string, _base: string, _token: string, method: string, path: string, body: string) => {
      if (method === 'GET') {
        expect(path).toBe('/config/devices/sensor-01/references')
        expect(body).toBe('')
      } else {
        expect(method).toBe('POST')
        expect(path).toBe('/command')
        expect(JSON.parse(body)).toEqual({ action: 'delete_config_entry', payload: { section: 'devices', item_id: 'sensor-01' } })
      }
      window.__geosyncStationResponse?.(request_id, 200, JSON.stringify({ ok: true, result: { references: [] } }))
    })
    window.GeosyncStationBridge = { request, discover: vi.fn(), download: vi.fn() }

    await station_request(CONNECTION, '/api/v1/config/devices/sensor-01/references')
    await delete_station_config_entry(CONNECTION, 'devices', 'sensor-01')
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('creates a device through the restricted command contract on Android bridge', async () => {
    const request = vi.fn((request_id: string, _base: string, _token: string, _method: string, path: string, body: string) => {
      expect(path).toBe('/command')
      expect(JSON.parse(body)).toEqual({ action: 'update_device_config', payload: expect.objectContaining({ previous_id: 'tps-manual' }) })
      window.__geosyncStationResponse?.(request_id, 200, JSON.stringify({ ok: true, result: { setup_id: 'tps-manual' } }))
    })
    window.GeosyncStationBridge = { request, discover: vi.fn(), download: vi.fn() }
    await create_station_device_config(CONNECTION, { id: 'tps-manual', kind: 'leica', name: 'Manual TPS', enabled: false, options: {} })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('uses the station PATCH endpoint for partial configuration updates in browsers', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ ok: true, result: { updated: true } }))
    vi.stubGlobal('fetch', fetch_mock)
    await patch_station_config(SAME_ORIGIN_CONNECTION, 'setups', { park_after_cycle: false }, 'setup-01')
    expect(fetch_mock.mock.calls[0]![0]).toBe(`${SAME_ORIGIN_CONNECTION.base_url}/api/v1/config/setups/setup-01`)
    expect(fetch_mock.mock.calls[0]![1]).toMatchObject({ method: 'PATCH' })
    expect(JSON.parse(fetch_mock.mock.calls[0]![1].body)).toEqual({ park_after_cycle: false })
  })

  it('renders station logs as plain console output', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({ ok: true, result: { lines: ['line 1', 'line 2'] } }))
    vi.stubGlobal('fetch', fetch_mock)
    await expect(read_station_logs(SAME_ORIGIN_CONNECTION, 20)).resolves.toBe('line 1\nline 2')
    expect(JSON.parse(fetch_mock.mock.calls[0]![1].body)).toMatchObject({
      action: 'logs', payload: { lines: 20 },
    })
  })

  it('uses the API base URL returned by discovery for following requests', async () => {
    const api_base_url = `${SAME_ORIGIN_CONNECTION.base_url}/api/v1`
    const fetch_mock = vi.fn()
      .mockResolvedValueOnce(respond({ api_base_url }))
      .mockResolvedValueOnce(respond({ station_id: 'station-1' }))
    vi.stubGlobal('fetch', fetch_mock)

    const discovered = await discover_station(SAME_ORIGIN_CONNECTION)
    await read_station_status({ ...SAME_ORIGIN_CONNECTION, api_base_url: discovered.api_base_url })

    expect(fetch_mock.mock.calls[1]![0]).toBe(`${api_base_url}/status`)
  })

  it('rejects an API base URL from a different origin', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond({
      api_base_url: 'https://other.example/api/v1',
    })))

    await expect(discover_station(SAME_ORIGIN_CONNECTION)).rejects.toThrow(
      'api_base_url станции не соответствует адресу подключения.',
    )
  })

  it('routes discovery and authenticated station requests through the Vite proxy', async () => {
    const api_base_url = `${CONNECTION.base_url}/api/v1`
    const fetch_mock = vi.fn()
      .mockResolvedValueOnce(respond({ api_base_url }))
      .mockResolvedValueOnce(respond({ station_id: 'station-1' }))
    vi.stubGlobal('fetch', fetch_mock)

    const discovered = await discover_station(CONNECTION)
    await read_station_status({ ...CONNECTION, api_base_url: discovered.api_base_url })

    expect(fetch_mock.mock.calls[0]![0]).toBe('/station-api/api/v1/discovery')
    expect(fetch_mock.mock.calls[0]![1].headers).toEqual({
      Accept: 'application/json', Authorization: 'Bearer station-token',
    })
    expect(fetch_mock.mock.calls[1]![0]).toBe('/station-api/api/v1/status')
    expect(fetch_mock.mock.calls[1]![1].headers).toMatchObject({
      Authorization: 'Bearer station-token',
    })
  })

  it('preserves and validates the Field_Node cycle summary', async () => {
    const cycle_response = {
      ok: true,
      result: {
        cycle_id: 'cycle-leica',
        cycle_type: 'leica',
        cycle_run_id: 'run-01',
        summary: {
          ok: false,
          status: 'completed_with_errors',
          failed_measurements_count: 1,
          measurement_records_count: 2,
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(cycle_response)))

    await expect(run_station_cycle(SAME_ORIGIN_CONNECTION, 'cycle-leica')).resolves.toEqual(
      cycle_response,
    )
  })

  it('does not accept an HTTP-success response without a cycle outcome', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond({ ok: true })))

    await expect(run_station_cycle(SAME_ORIGIN_CONNECTION, 'cycle-leica')).rejects.toThrow(
      'Станция вернула неполную сводку выполнения цикла.',
    )
  })

  it('discovers local stations through the Android bridge', async () => {
    const stations = [{
      service_name: 'geosync-station-01',
      host: '192.168.77.1',
      port: 8766,
      base_url: 'http://192.168.77.1:8766',
    }]
    const discover = vi.fn((request_id: string) => {
      window.__geosyncStationResponse?.(request_id, 200, JSON.stringify(stations))
    })
    window.GeosyncStationBridge = { request: vi.fn(), discover, download: vi.fn() }

    await expect(discover_local_stations()).resolves.toEqual(stations)
    expect(discover).toHaveBeenCalledWith(expect.stringMatching(/^station-\d+$/))
  })
})

describe('KTS-591 recovery', () => {
  it.each([
    [false, false, false],
    [true, true, false],
    [true, false, true],
  ])('checkpoint %s, stop required %s, allow verification %s', async (checkpoint, stop, allowed) => {
    const device = { id: 'k', name: 'K', kind: 'tps', driver: 'kolida_kts591', enabled: true,
      options: { kolida_serial: '123' } }
    const session = { device_id: 'k', driver: device.driver, face_modes: ['face_i'],
      kolida_pending: 'observation', recovery_available: checkpoint, motion_stop_required: stop }
    const fetch = vi.fn().mockResolvedValueOnce(respond([device]))
      .mockResolvedValueOnce(respond({ leica_sessions: { k: session } }))
    vi.stubGlobal('fetch', fetch)
    const check = verify_kolida_device(CONNECTION, 'k', '123')
    if (allowed) await expect(check).resolves.toBeUndefined()
    else await expect(check).rejects.toThrow('Предыдущая операция')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})


describe('KTS-591 pending reset route', () => {
  it('allows only the authenticated POST reset endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond({ok: true, result: {ok: true, reset: false, reason: 'no_pending_command'}}))
    vi.stubGlobal('fetch', fetchMock)
    await expect(reset_station_telescope_pending(CONNECTION, 'leica-auto-COM3')).resolves.toMatchObject({ok:true})
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('/tps/leica-auto-COM3/reset-pending')
    await expect(station_request(CONNECTION, '/api/v1/tps/leica-auto-COM3/reset-pending')).rejects.toThrow()
    vi.unstubAllGlobals()
  })
})
