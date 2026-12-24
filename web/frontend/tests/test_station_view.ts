import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as station_client from '@/api/station_client'
import StationView from '@/views/station_view.vue'

const mocks = vi.hoisted(() => ({
  discover_station: vi.fn(),
  learn_station_point: vi.fn(),
  measure_station_point: vi.fn(),
  patch_station_cycle: vi.fn(),
  read_station_logs: vi.fn(),
  load_station_connection: vi.fn(),
  read_station_cycles: vi.fn(),
  read_station_devices: vi.fn(),
  read_station_device_drivers: vi.fn(),
  read_station_discovered_devices: vi.fn(),
  read_station_points: vi.fn(),
  read_station_recent_data: vi.fn(),
  read_station_setups: vi.fn(),
  read_station_status: vi.fn(),
  read_station_system: vi.fn(),
  run_station_cycle: vi.fn(),
  save_station_connection: vi.fn(),
  clear_station_connection: vi.fn(),
  read_station_config_section: vi.fn(),
  run_station_command: vi.fn(),
  patch_station_config: vi.fn(),
  delete_station_measurements: vi.fn(),
  download_station_export: vi.fn(),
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
  mocks.learn_station_point.mockResolvedValue({ ok: true, result: { point_id: 'P-001', learned_faces: {} } })
  mocks.measure_station_point.mockResolvedValue({ ok: true, result: { measurements: [{ point_id: 'P-001', ok: true }] } })
  mocks.read_station_logs.mockResolvedValue('log line 1\nlog line 2')
  mocks.patch_station_cycle.mockResolvedValue({ ok: true, result: { updated: true } })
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
    collected_at: '2026-12-10T10:00:00Z',
    os: { name: 'Linux', kernel_release: '6.12.0', architecture: 'aarch64', hostname: 'geosync-node' },
    runtime: { python_version: '3.12.1', pid: 1234, cpu_count: 4, uptime_seconds: 90061, load_average_1_5_15: [0.25, 0.5, 0.75] },
    memory: { total_bytes: 4 * 1024 ** 3, used_bytes: 3 * 1024 ** 3, available_bytes: 1024 ** 3 },
    filesystem: { path: '/var/lib/geosync/data', total_bytes: 16 * 1024 ** 3, used_bytes: 12 * 1024 ** 3, free_bytes: 4 * 1024 ** 3 },
  })
  mocks.read_station_cycles.mockResolvedValue([CYCLE, SENSOR_CYCLE])
  mocks.read_station_devices.mockResolvedValue([
    { id: 'tps-01', kind: 'tps', name: 'Тахеометр', enabled: true, driver: 'geocom' },
    { id: 'sensor-01', kind: 'sensor', name: 'Термометр', enabled: true },
  ])
  mocks.read_station_device_drivers.mockResolvedValue([
    { key: 'geocom', name: 'Leica GeoCOM', device_kind: 'tps', sensor_type: 'totalstation',
      description: 'GeoCOM', observations: [], link_modes: ['rs232'],
      capabilities: { supports_activation: true, supports_auto_activation: true, supports_parking: true, supports_aiming: true } },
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
  vi.stubGlobal('confirm', vi.fn(() => true))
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
    expect(wrapper.text()).toContain('Информация о системе')
    expect(wrapper.text()).toContain('01:01:01:01')
    expect(wrapper.text()).toContain('4 ГБ')
    expect(wrapper.text()).toContain('3 ГБ')
    expect(wrapper.text()).toContain('25%')
    expect(wrapper.text()).toContain('geosync-node')
    expect(wrapper.text()).toContain('Средняя нагрузка (1 / 5 / 15 мин)')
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

  it('executes exactly one verified positioning step for each button click', async () => {
    const aim_spy = vi.spyOn(station_client, 'aim_station_telescope').mockResolvedValue({
      ok: true, result: { ok: true, verified: true, after_rad: [1.25, 1.5] },
    })
    const wrapper = mount(StationView, { global: { stubs: { teleport: true } } })
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text() === 'Ручное управление')!.trigger('click')
    await flushPromises()

    const step = wrapper.find('input[aria-label="Угол одного шага наведения в градусах"]')
    await step.setValue('0.25')
    const right = wrapper.find('button[aria-label="Поворот вправо"]')
    await right.trigger('pointerdown')
    expect(aim_spy).not.toHaveBeenCalled()
    await right.trigger('click')
    await flushPromises()

    expect(aim_spy).toHaveBeenCalledTimes(1)
    expect(aim_spy).toHaveBeenCalledWith(expect.objectContaining({ token: 'station-token' }), 'tps-01', 0.25, 0)
    expect(wrapper.text()).toContain('Выполнен и проверен один шаг 0.25°')
    expect(wrapper.text()).toContain('1.250000 рад')
    wrapper.unmount()
    aim_spy.mockRestore()
  })

  it('blocks manual activation and aiming when the selected driver does not advertise capabilities', async () => {
    mocks.read_station_device_drivers.mockResolvedValue([
      { key: 'unknown-driver', name: 'Неизвестный', device_kind: 'tps', sensor_type: 'totalstation',
        description: '', observations: [], link_modes: [], capabilities: {} },
    ])
    mocks.read_station_devices.mockResolvedValue([
      { id: 'tps-01', kind: 'tps', name: 'Неизвестный тахеометр', enabled: true, driver: 'unknown-driver' },
    ])
    const aim_spy = vi.spyOn(station_client, 'aim_station_telescope')
    const activate_spy = vi.spyOn(station_client, 'activate_station_telescope')
    const wrapper = mount(StationView, { global: { stubs: { teleport: true } } })
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text() === 'Ручное управление')!.trigger('click')
    await flushPromises()
    expect((wrapper.find('button[aria-label="Поворот вправо"]').element as HTMLButtonElement).disabled).toBe(true)
    expect((wrapper.findAll('button').find(button => button.text() === 'Активировать прибор')!.element as HTMLButtonElement).disabled).toBe(true)
    expect(aim_spy).not.toHaveBeenCalled()
    expect(activate_spy).not.toHaveBeenCalled()
    wrapper.unmount()
    aim_spy.mockRestore()
    activate_spy.mockRestore()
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

  it('shows the System command output with formatted bytes and uptime', async () => {
    mocks.run_station_command.mockResolvedValue({ ok: true, result: {
      collected_at: '2026-12-11T08:00:00Z',
      os: { name: 'Linux', kernel_release: '6.1', architecture: 'aarch64', hostname: 'geosync-node' },
      runtime: { uptime_seconds: 93784, cpu_count: 4, load_average_1_5_15: [0.25, 0.5, 0.75] },
      memory: { total_bytes: 1073741824, used_bytes: 536870912, available_bytes: 536870912 },
      filesystem: { path: '/data', total_bytes: 8589934592, used_bytes: 6442450944, free_bytes: 2147483648 },
    } })
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text() === 'Конфигурация и данные')!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Система')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Время работы: 01:02:03:04')
    expect(wrapper.text()).toContain('Всего: 1 ГБ')
    expect(wrapper.text()).toContain('Всего: 8 ГБ')
    expect(wrapper.text()).not.toContain('1073741824')
    expect(wrapper.text()).not.toContain('93784')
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

  it('runs Learn and Measure single using selected station, point, setup and face mode', async () => {
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    await wrapper.find('input[placeholder="Название новой / существующей точки"]').setValue('Контрольная точка')
    await wrapper.findAll('button').find((button) => button.text().includes('Learn — обучить точку'))!.trigger('click')
    await flushPromises()
    expect(mocks.learn_station_point).toHaveBeenCalledWith(expect.objectContaining({ token: 'station-token' }), 'tps-01', {
      point_id: 'P-001', setup_id: 'setup-01', face_mode: 'per_point_two_face', use_atr: true, point_name: 'Контрольная точка',
    })
    expect(wrapper.text()).toContain('Результат Learn')

    await wrapper.findAll('button').find((button) => button.text().includes('Measure single'))!.trigger('click')
    await flushPromises()
    expect(mocks.measure_station_point).toHaveBeenCalledWith(expect.objectContaining({ token: 'station-token' }), 'tps-01', {
      point_ids: ['P-001'], setup_id: 'setup-01', face_mode: 'per_point_two_face', use_atr: true,
      allow_single_face: true,
    })
    expect(wrapper.text()).toContain('Результат Measure single')
    wrapper.unmount()
  })

  it('calculates an unknown station from three Learn records and PATCHes the selected setup', async () => {
    const learned = [
      { event_id: 'learn-1', kind: 'learn', ok: true, point_id: 'FIX-1', point_name: 'FIX-1', hz_rad: 0.9580026035475675, v_rad: 1.4411726847002497, slope_distance_m: 36.360555551311364, point_snapshot: { reflector_height_m: 1.5 }, setup_snapshot: { instrument_height_m: 1.8 } },
      { event_id: 'learn-2', kind: 'learn', ok: true, point_id: 'FIX-2', point_name: 'FIX-2', hz_rad: 2.528798930342464, v_rad: 1.393330092794582, slope_distance_m: 54.94624645960814, point_snapshot: { reflector_height_m: 1.5 }, setup_snapshot: { instrument_height_m: 1.8 } },
      { event_id: 'learn-3', kind: 'learn', ok: true, point_id: 'FIX-3', point_name: 'FIX-3', hz_rad: 5.441159650655262, v_rad: 1.6245833250769641, slope_distance_m: 42.781888691360976, point_snapshot: { reflector_height_m: 1.5 }, setup_snapshot: { instrument_height_m: 1.8 } },
    ]
    mocks.patch_station_config.mockResolvedValue({ ok: true, result: { updated: true } })
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    mocks.read_station_recent_data.mockResolvedValueOnce({ count: 3, records: learned })
    await wrapper.findAll('button').find((button) => button.text() === 'Расчёт стояния')!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Загрузить Learn')!.trigger('click')
    await flushPromises()

    const rows = wrapper.findAll('.resection-row')
    const coordinates = [
      ['530', '720', '125'], ['470', '745', '130'], ['515', '660', '118'],
    ]
    for (let index = 0; index < rows.length; index += 1) {
      await rows[index]!.find('select').setValue(`learn-${index + 1}`)
      const inputs = rows[index]!.findAll('input')
      for (let coordinate = 0; coordinate < 3; coordinate += 1) {
        await inputs[coordinate]!.setValue(coordinates[index]![coordinate])
      }
    }
    await wrapper.findAll('button').find((button) => button.text() === 'Рассчитать координаты')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('500.0000')
    expect(wrapper.text()).toContain('700.0000')
    expect(wrapper.text()).toContain('120.0000')
    expect(wrapper.text()).toContain('0.37000000')
    await wrapper.findAll('button').find((button) => button.text().includes('Записать координаты в Setup'))!.trigger('click')
    await flushPromises()
    expect(mocks.patch_station_config).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'station-token' }), 'setups',
      expect.objectContaining({ northing: expect.closeTo(500, 5), easting: expect.closeTo(700, 5), height: expect.closeTo(120, 5), zerodir_rad: expect.closeTo(0.37, 6) }),
      'setup-01',
    )
    wrapper.unmount()
  })

  it('edits and saves a cycle schedule through the station API command', async () => {
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const editor = wrapper.findAll('.cycle-schedule-editor')[0]!
    await editor.find('input[type="checkbox"]').setValue(true)
    const time_inputs = editor.findAll('input[type="time"]')
    await time_inputs[0]!.setValue('02:00')
    await time_inputs[1]!.setValue('06:00')
    const date_inputs = editor.findAll('input[type="text"]')
    await date_inputs[0]!.setValue('15.01.2026')
    await date_inputs[1]!.setValue('20.01.2026')
    await editor.findAll('button').find((button) => button.text() === 'Сохранить расписание')!.trigger('click')
    await flushPromises()

    expect(mocks.patch_station_cycle).toHaveBeenCalledWith(expect.objectContaining({ token: 'station-token' }), CYCLE.id, {
      schedule: {
        enabled: true,
        start_time: '02:00',
        end_time: '06:00',
        start_date: '15.01.2026',
        end_date: '20.01.2026',
      },
    })
    expect(wrapper.text()).toContain('Расписание цикла сохранено.')
    wrapper.unmount()
  })

  it('shows station logs in a console-style output panel', async () => {
    const wrapper = mount(StationView)
    await wrapper.find('input[type="url"]').setValue('http://192.168.77.1:8766')
    await wrapper.find('input[type="password"]').setValue('station-token')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text() === 'Показать журнал')!.trigger('click')
    await flushPromises()
    expect(mocks.read_station_logs).toHaveBeenCalledWith(expect.objectContaining({ token: 'station-token' }), 200)
    expect(wrapper.text()).toContain('log line 1')
    expect(wrapper.text()).toContain('log line 2')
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
