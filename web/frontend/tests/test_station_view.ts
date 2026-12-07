import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as station_client from '@/api/station_client'
import StationView from '@/views/station_view.vue'

const mocks = vi.hoisted(() => ({
  discover_station: vi.fn(),
  load_station_connection: vi.fn(),
  read_station_cycles: vi.fn(),
  read_station_devices: vi.fn(),
  read_station_discovered_devices: vi.fn(),
  read_station_points: vi.fn(),
  read_station_recent_data: vi.fn(),
  read_station_setups: vi.fn(),
  read_station_status: vi.fn(),
  read_station_system: vi.fn(),
  run_station_cycle: vi.fn(),
  save_station_connection: vi.fn(),
  clear_station_connection: vi.fn(),
}))

vi.mock('@/api/station_client', async (import_original) => {
  const actual = await import_original<typeof import('@/api/station_client')>()
  return { ...actual, ...mocks }
})

const CYCLE = {
  id: 'cycle-monitoring',
  name: 'Контрольные точки',
  cycle_type: 'leica',
  enabled: true,
  device_id: 'tps-01',
  setup_id: 'setup-01',
  point_ids: ['P-001'],
}

const SENSOR_CYCLE = {
  id: 'cycle-sensors',
  name: 'Метеоданные',
  cycle_type: 'sensors',
  enabled: true,
  sensor_ids: ['sensor-01'],
}

function setup_connected_station(): void {
  mocks.discover_station.mockResolvedValue({
    station_id: 'station-01',
    station_name: 'Полевой пост',
    api_base_url: 'http://192.168.77.1:8766/api/v1',
  })
  mocks.read_station_status.mockResolvedValue({
    managers: {
      cycles: { name: 'cycles', started: true },
      storage: { name: 'storage', started: true, pending_sync: 4 },
    },
  })
  mocks.read_station_system.mockResolvedValue({
    os: { name: 'Linux', architecture: 'aarch64' },
    runtime: { uptime_seconds: 90000 },
    memory: { available_bytes: 1048576 },
    filesystem: { free_bytes: 2097152 },
  })
  mocks.read_station_cycles.mockResolvedValue([CYCLE, SENSOR_CYCLE])
  mocks.read_station_devices.mockResolvedValue([
    { id: 'tps-01', kind: 'tps', name: 'Тахеометр', enabled: true, driver: 'geocom' },
    { id: 'sensor-01', kind: 'sensor', name: 'Термометр', enabled: true },
  ])
  mocks.read_station_discovered_devices.mockResolvedValue({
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
  })
  mocks.read_station_points.mockResolvedValue([
    { id: 'P-001', name: 'Контрольная точка', northing: 10, easting: 20, lens_shift_mm: 0 },
  ])
  mocks.read_station_setups.mockResolvedValue([
    { id: 'setup-01', name: 'Основная установка', northing: 30, easting: 40 },
  ])
  mocks.read_station_recent_data.mockResolvedValue({
    count: 1,
    records: [{
      event_id: 'event-01',
      kind: 'tps_observation',
      ok: true,
      point_name: 'P-001',
      cycle_type: 'leica',
      geocom_raw: [{ rpc_id: 2167, response: '%R1P,0,0:...' }],
    }],
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.load_station_connection.mockReturnValue({ base_url: '', token: '' })
  setup_connected_station()
})

describe('station screen', () => {
  it('connects with the station URL and token, then shows status and raw records', async () => {
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.discover_station).toHaveBeenCalledWith({
      base_url: 'http://192.168.77.1:8766',
      token: 'station-token',
    })
    expect(mocks.read_station_status).toHaveBeenCalled()
    expect(wrapper.text()).toContain('Узел')
    expect(wrapper.text()).not.toContain('Field_Node')
    expect(wrapper.text()).toContain('Полевой пост')
    expect(wrapper.text()).toContain('Ожидают синхронизации: 4')
    expect(wrapper.text()).toContain('Leica / TPS')
    expect(wrapper.text()).toContain('Тахеометр')
    expect(wrapper.text()).toContain('Термометр')
    expect(wrapper.text()).toContain('P-001')
    expect(wrapper.text()).toContain('Контрольная точка')
    expect(wrapper.text()).toContain('Основная установка')
    expect(wrapper.text()).toContain('leica-auto-ttyUSB1')
    expect(wrapper.text()).toContain('/dev/ttyUSB1')
    expect(wrapper.text()).toContain('Датчики: Термометр (sensor-01)')

    await wrapper.find('.record-row summary').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Исходные данные')
    expect(wrapper.text()).toContain('2167')
    wrapper.unmount()
  })

  it('starts an enabled cycle and refreshes the station data', async () => {
    mocks.run_station_cycle.mockResolvedValue({
      ok: true,
      result: {
        cycle_id: CYCLE.id,
        cycle_type: 'leica',
        cycle_run_id: 'run-01',
        summary: {
          ok: true,
          status: 'completed',
          failed_measurements_count: 0,
          measurement_records_count: 1,
        },
      },
    })
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text() === 'Запустить сейчас')!.trigger('click')
    await flushPromises()

    expect(mocks.run_station_cycle).toHaveBeenCalledWith({
      base_url: 'http://192.168.77.1:8766',
      api_base_url: 'http://192.168.77.1:8766/api/v1',
      token: 'station-token',
    }, 'cycle-monitoring')
    expect(mocks.read_station_status).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('Цикл выполнен')
    expect(wrapper.text()).toMatch(/неуспешных измерений 0\s+из 1/)
    wrapper.unmount()
  })

  it('keeps the confirmed cycle outcome visible if the follow-up refresh fails', async () => {
    mocks.run_station_cycle.mockResolvedValue({
      ok: true,
      result: {
        cycle_id: CYCLE.id,
        cycle_type: 'leica',
        cycle_run_id: 'run-02',
        summary: {
          ok: false,
          status: 'completed_with_errors',
          failed_measurements_count: 1,
          measurement_records_count: 2,
        },
      },
    })
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    mocks.read_station_status.mockRejectedValueOnce(new Error('refresh failed'))
    await wrapper.findAll('button').find((button) => button.text() === 'Запустить сейчас')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Цикл завершился с ошибками')
    expect(wrapper.text()).toContain('completed_with_errors')
    expect(wrapper.text()).toMatch(/неуспешных измерений 1\s+из 2/)
    expect(wrapper.text()).toContain('обновить данные станции не удалось')
    wrapper.unmount()
  })

  it('shows a useful error when station authorization fails', async () => {
    mocks.read_station_status.mockRejectedValue(new station_client.StationApiError(401, 'unauthorized'))
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('wrong-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('Токен не принят станцией.')
    wrapper.unmount()
  })
})
