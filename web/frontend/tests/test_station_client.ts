import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clear_station_connection,
  discover_local_stations,
  discover_station,
  load_station_connection,
  read_station_cycles,
  read_station_devices,
  read_station_discovered_devices,
  read_station_points,
  read_station_setups,
  read_station_status,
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
  sessionStorage.clear()
  window.GeosyncStationBridge = undefined
  window.__geosyncStationResponse = undefined
})

describe('station API client', () => {
  it('stores the station address and token only in session storage', () => {
    save_station_connection(CONNECTION)

    expect(load_station_connection()).toEqual(CONNECTION)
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

  it('does not send credentials to the public discovery endpoint', async () => {
    const fetch_mock = vi.fn().mockResolvedValue(respond({
      station_id: 'station-1',
      api_base_url: `${SAME_ORIGIN_CONNECTION.base_url}/api/v1`,
    }))
    vi.stubGlobal('fetch', fetch_mock)

    await discover_station(SAME_ORIGIN_CONNECTION)

    expect(fetch_mock.mock.calls[0]![1].headers).toEqual({ Accept: 'application/json' })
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
    window.GeosyncStationBridge = { request, discover: vi.fn() }

    const result = await read_station_status(SAME_ORIGIN_CONNECTION)

    expect(request).toHaveBeenCalledWith(
      'station-1',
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

  it('validates cycles returned by the station before exposing them to the UI', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond([
      { id: 'cycle-leica', name: 'Leica', cycle_type: 'leica', enabled: true },
      { id: 7, name: 'Invalid', enabled: true },
    ])))

    await expect(read_station_cycles(SAME_ORIGIN_CONNECTION)).rejects.toThrow(
      'Станция вернула цикл, не соответствующий контракту Field_Node.',
    )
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

  it('rejects cross-origin production browser requests before sending credentials', async () => {
    const fetch_mock = vi.fn()
    vi.stubGlobal('fetch', fetch_mock)

    await expect(read_station_status(CONNECTION)).rejects.toThrow('из-за CORS')
    expect(fetch_mock).not.toHaveBeenCalled()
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
    window.GeosyncStationBridge = { request: vi.fn(), discover }

    await expect(discover_local_stations()).resolves.toEqual(stations)
    expect(discover).toHaveBeenCalledWith(expect.stringMatching(/^station-\d+$/))
  })
})
