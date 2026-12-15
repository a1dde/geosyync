import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/api/client'
import SensorsView from '@/views/sensors_view.vue'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

it.each(['backsight', 'azimuth', 'free_station'])('measures and applies %s orientation to the selected TPS', async (mode) => {
  const setup = { id: 5, connection: 13, pts_id: 1, cycle: 7, northing: 10, easting: 20,
    height: 30, zerodir: 0.5, hi: 1.5, setup_pnt: { name: 'Station' } }
  const points = [2, 3].map((record_id) => ({ id: record_id, name: `P${record_id}`, status: 1, decrease_cycle: null,
    init_northing: record_id, init_easting: record_id, init_height: 0, hv: 0, reflector_const: 0 }))
  const other = { ...setup, id: 4, connection: 12, setup_pnt: { name: 'Other station' } }
  const stations = vi.spyOn(api, 'tps_stations').mockResolvedValue([other, setup] as never)
  vi.spyOn(api, 'points').mockResolvedValue(points as never)
  vi.spyOn(api, 'point_statuses').mockResolvedValue([{ id: 1, name: 'fixed' }] as never)
  const connections = vi.spyOn(api, 'connections').mockResolvedValue([])
  vi.spyOn(api, 'sensors').mockResolvedValue([])
  vi.spyOn(api, 'sensor_drivers').mockResolvedValue([])
  vi.spyOn(api, 'core_sensors').mockResolvedValue({ tps: [], stream: [] })
  vi.spyOn(api, 'measurement_cycles').mockResolvedValue([])
  vi.spyOn(api, 'application_status').mockResolvedValue({ reachable: true, detail: {} } as never)
  const observation = { point_id: null, hz_dir: 0.5, v_dir: 1.5, s_dist: 10 }
  const observe = vi.spyOn(api, 'make_measure').mockResolvedValue(observation)
  const preview = vi.spyOn(api, 'preview_backsight').mockResolvedValue({
    zerodir_rad: 0.25, residual_plan_m: 0.1, residual_v_rad: 0.01,
  })
  const estimate = { northing: 10, easting: 20, height: 30, ambiguous_geometry: false,
    selected_by_approximate_station: false, alternative_positions: [], note: null }
  vi.spyOn(api, 'preprocess_tps_orientation').mockResolvedValue(estimate)
  const solve = vi.spyOn(api, 'orientate_tps').mockResolvedValue({
    setup_id: 5, setup: { ...setup, mn: 0.002, me: 0.003, mH: 0.004 },
    preprocessing: estimate, sigma0: 1, dof: 1, iterations: 1,
    covariance_neh: null, residuals: [], warnings: [],
  })
  const save = vi.spyOn(api, 'update_tps_setup').mockResolvedValue(setup as never)
  const save_orientation = vi.spyOn(api, 'save_orientation').mockResolvedValue(setup as never)
  const wrapper = mount(SensorsView, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const click = async (label: string) => {
    await wrapper.findAll('button').find((button) => button.text() === label)!.trigger('click')
    await flushPromises()
  }
  if (mode === 'backsight') {
    await click('Добавить тахеометр')
    expect(wrapper.find('[aria-label="Настройки подключения"]').exists()).toBe(true)
    const connection = wrapper.get('[aria-label="Настройки подключения"]')
    await connection.findAll('button').find((button) => button.text() === 'Отмена')!.trigger('click')
    expect(wrapper.find('[aria-label="Настройки подключения"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Новая станция"]').exists()).toBe(false)

    connections.mockResolvedValue([{ id: 20, name: 'Свободное подключение' }] as never)
    await click('Обновить')
    await click('Добавить тахеометр')
    expect(wrapper.find('[aria-label="Настройки подключения"]').exists()).toBe(false)
    expect(wrapper.get('[role="dialog"] select').text()).toContain('Свободное подключение')
    await click('Отмена')

    const create_connection = vi.spyOn(api, 'create_connection').mockResolvedValue({
      id: 21, name: 'Новый порт', config_json: { kind: 'tps' },
    } as never)
    await click('Добавить вручную · новое подключение')
    const editor = wrapper.get('[aria-label="Настройки подключения"]')
    await editor.findAll('input')[0]!.setValue('Новый порт')
    await editor.findAll('input')[1]!.setValue('COM3')
    await editor.get('form').trigger('submit')
    await flushPromises()
    expect(create_connection).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[aria-label="Настройки подключения"]').exists()).toBe(false)
    expect((wrapper.get('[role="dialog"] select').element as HTMLSelectElement).value).toBe('21')
    await click('Отмена')
  }
  await wrapper.findAll('tbody tr')[1]!.trigger('click')
  if (mode === 'backsight') {
    const test_connection = vi.spyOn(api, 'test_tps_connection').mockResolvedValue({ ok: true })
    const info = vi.spyOn(api, 'instrument_info').mockResolvedValue({ ok: true, fields: [] })
    const disconnect = vi.spyOn(api, 'disconnect_tps').mockResolvedValue(undefined)
    const motion = vi.spyOn(api, 'test_tps_motion').mockResolvedValue(observation)
    await click('Тест Beep')
    await click('Рабочий тест')
    expect(motion).toHaveBeenCalledWith(13)
    expect(wrapper.get('.tps-diagnostics dl').text()).toContain('10.0000')
    await click('Сведения')
    await wrapper.get('[aria-labelledby="info-title"]').findAll('button').find((button) => button.text() === 'Закрыть')!.trigger('click')
    await click('Закрыть сеанс связи')
    expect(test_connection).toHaveBeenCalledWith(13)
    expect(info).toHaveBeenCalledWith(13)
    expect(disconnect).toHaveBeenCalledWith(13)
  }
  await click('Настроить положение')
  expect(wrapper.findAll('button').filter((button) => button.text() === 'Ориентировать')).toHaveLength(1)
  const position_dialog = wrapper.get('[aria-labelledby="tps-position-title"]')
  expect(position_dialog.findAll('button').filter((button) => button.text() === 'Ориентировать')).toHaveLength(0)
  await position_dialog.findAll('button').find((button) => button.text() === 'Отмена')!.trigger('click')
  await click('Ориентировать')
  const dialog = wrapper.get('[aria-labelledby="orientation-title"]')
  await dialog.get('select').setValue(mode)

  if (mode === 'azimuth') {
    await dialog.get('input').setValue('12°34′56,7″')
    await click('Измерить')
    expect(observe).toHaveBeenCalledWith(13, false)
  } else {
    await dialog.findAll('select')[1]!.setValue(2)
    await click('Измерить')
    expect(observe).toHaveBeenCalledWith(13)
    if (mode === 'backsight') {
      expect(preview).toHaveBeenCalledWith(5, 2, observation)
      expect(dialog.text()).toContain('0.100 м')
    } else {
      await dialog.findAll('select')[1]!.setValue(3)
      await click('Измерить')
      const actions = dialog.findAll('button').map((button) => button.text())
      expect(actions.indexOf('Предварительный расчёт')).toBeLessThan(actions.indexOf('Уравнять'))
      expect(actions.indexOf('Уравнять')).toBeLessThan(actions.indexOf('Применить'))
      expect(dialog.findAll('button').find((button) => button.text() === 'Применить')!.attributes('disabled')).toBeDefined()
      await click('Предварительный расчёт')
      await click('Уравнять')
      expect(solve.mock.calls[0]![0].measurements.map((item) => item.point_id)).toEqual([2, 3])
    }
  }
  expect(save).not.toHaveBeenCalled()
  await click('Применить')
  if (mode === 'free_station') {
    expect(save).not.toHaveBeenCalled()
    expect(save_orientation).toHaveBeenCalledWith(
      5, expect.objectContaining({ zerodir: 0.5, mn: 0.002, me: 0.003, mH: 0.004 }),
      [2, 3].map((point_id) => ({ ...observation, point_id })),
    )
  } else {
    const azimuth_rad = (12 + 34 / 60 + 56.7 / 3600) * Math.PI / 180
    const [[setup_id, patch]] = save.mock.calls
    expect(setup_id).toBe(5)
    expect(patch.zerodir).toBeCloseTo(mode === 'backsight' ? 0.25 : 0.5 - azimuth_rad)
    expect(save_orientation).not.toHaveBeenCalled()
  }
  if (mode === 'backsight') {
    save.mockClear()
    await click('Настроить положение')
    const position = wrapper.get('[aria-labelledby="tps-position-title"]')
    await position.get('input').setValue('')
    await click('Сохранить положение')
    expect(save).not.toHaveBeenCalled()
    expect(position.get('[role="alert"]').text()).toContain('высоту прибора')
    await position.get('input').setValue('1,75')
    await click('Сохранить положение')
    expect(save).toHaveBeenLastCalledWith(5, { hi: 1.75 })

    await click('Настроить положение')
    await wrapper.get('[aria-labelledby="tps-position-title"] select').setValue('2')
    stations.mockResolvedValue([other, {
      ...setup, pts_id: 2, northing: 2, easting: 2, height: 0, zerodir: null, setup_pnt: { name: 'P2' },
    }] as never)
    await click('Сохранить положение')
    expect(wrapper.get('.station-actions summary').text()).toBe('Настройки тахеометра · P2')
    expect(wrapper.get('.station-context').text()).toContain('Требуется')
    expect(save).toHaveBeenLastCalledWith(5, {
      hi: 1.5, pts_id: 2, northing: 2, easting: 2, height: 0,
      mn: 0.001, me: 0.001, mH: 0.002, zerodir: null,
    })
  }
  wrapper.unmount()
})

it('edits calculation corrections on the selected TPS connection', async () => {
  const setup = { id: 5, connection: 13, pts_id: 1, cycle: 7, northing: 10, easting: 20,
    height: 30, zerodir: 0.5, hi: 1.5, setup_pnt: { name: 'Station' } }
  const connection = {
    id: 13, name: 'TPS', serial_port: 'COM13', baud: 115200, bus_address: null,
    link_mode: 'serial', enabled: 1, initialize_on_start: 0, tcp_host: null, tcp_port: null,
    config_json: {
      kind: 'tps',
      edm_atmospheric: true,
      edm_temperature: 20,
      edm_pressure: 1013.25,
      edm_humidity: 0.6,
      edm_additive_constant_mm: 12,
    },
  }
  vi.spyOn(api, 'tps_stations').mockResolvedValue([setup] as never)
  vi.spyOn(api, 'points').mockResolvedValue([] as never)
  vi.spyOn(api, 'point_statuses').mockResolvedValue([] as never)
  vi.spyOn(api, 'connections').mockResolvedValue([connection] as never)
  vi.spyOn(api, 'sensors').mockResolvedValue([] as never)
  vi.spyOn(api, 'sensor_drivers').mockResolvedValue([])
  vi.spyOn(api, 'core_sensors').mockResolvedValue({ tps: [], stream: [] })
  vi.spyOn(api, 'measurement_cycles').mockResolvedValue([])
  const update = vi.spyOn(api, 'update_connection').mockResolvedValue(connection as never)

  const wrapper = mount(SensorsView, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await wrapper.findAll('tbody tr').find((row) => row.text().includes('Station'))!.trigger('click')
  await wrapper.findAll('button').find((button) => button.text() === 'Поправки расчёта')!.trigger('click')
  const dialog = wrapper.get('[aria-labelledby="calculation-settings-title"]')

  expect((dialog.get('input[name="edm_humidity"]').element as HTMLInputElement).value).toBe('60')
  await dialog.get('select[name="edm_atmospheric"]').setValue('false')
  await dialog.get('input[name="edm_temperature"]').setValue('15')
  await dialog.get('input[name="edm_pressure"]').setValue('990')
  await dialog.get('input[name="edm_humidity"]').setValue('55')
  await dialog.get('select[name="edm_sea_level"]').setValue('true')
  await dialog.get('input[name="sensor_height"]').setValue('125')
  await dialog.get('select[name="refraction_enabled"]').setValue('true')
  await dialog.get('input[name="refraction_k"]').setValue('0.14')
  await dialog.findAll('button').find((button) => button.text() === 'Сохранить поправки')!.trigger('click')
  await flushPromises()

  expect(update).toHaveBeenCalledWith(13, {
    config_json: {
      ...connection.config_json,
      edm_atmospheric: false,
      edm_temperature: 15,
      edm_pressure: 990,
      edm_humidity: 0.55,
      edm_sea_level: true,
      sensor_height: 125,
      refraction_enabled: true,
      refraction_k: 0.14,
    },
  })
  expect(wrapper.text()).toContain('Поправки расчёта сохранены')
  wrapper.unmount()
})
