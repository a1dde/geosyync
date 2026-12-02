import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'

import { ApiError, api } from '@/api/client'
import PointsView from '@/views/points_view.vue'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

function mock_point_and_setup() {
  vi.spyOn(api, 'points').mockResolvedValue([{ id: 3, name: 'P3', decrease_cycle: null, status: 3,
    init_northing: 110, init_easting: 200, init_height: 15 }] as never)
  vi.spyOn(api, 'point_current').mockResolvedValue(null)
  vi.spyOn(api, 'point_statuses').mockResolvedValue([])
  vi.spyOn(api, 'measurement_cycles').mockResolvedValue([{ id: 7, date: '2026-11-23T10:00:00' }])
  vi.spyOn(api, 'tps_stations').mockResolvedValue([
    { id: 5, connection: 13, pts_id: 1, zerodir: 0, setup_pnt: { name: 'Station' } },
  ] as never)
}

it('restores the selected point after reload and deletes it only on confirmation', async () => {
  mock_point_and_setup()
  const remove = vi.spyOn(api, 'delete_point').mockResolvedValue({ id: 3 } as never)
  const initial = mount(PointsView)
  await flushPromises()
  await initial.get('tbody tr').trigger('click')
  initial.unmount()

  const wrapper = mount(PointsView)
  try {
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text() === 'Удалить пункт')!.trigger('click')
    expect(remove).not.toHaveBeenCalled()
    vi.mocked(api.points).mockResolvedValue([])
    await wrapper.get('[aria-labelledby="delete-point-title"] .btn-primary').trigger('click')
    await flushPromises()
    expect(remove).toHaveBeenCalledWith(3)
    expect(wrapper.text()).toContain('Пункт «P3» удалён')
  } finally {
    wrapper.unmount()
  }
})

it('shows Learn coordinates before allowing the separate save', async () => {
  mock_point_and_setup()
  vi.mocked(api.points).mockResolvedValue([{
    id: 3, name: 'P3', decrease_cycle: null, status: 3,
    init_northing: 109, init_easting: 201, init_height: 14,
  }] as never)
  const preview = {
    target: { point_id: 3, setup_id: 5, cycle_id: 7 },
    observation: { hz_dir: 0, v_dir: 1.5, s_dist: 10 },
    displacement: { northing: 110, easting: 200, height: 15, mn: 0, me: 0, mH: 0, n_disp: 0, e_disp: 0, H_disp: 0 },
    initial_coordinates: { init_northing: 109, init_easting: 201, init_height: 14 },
    updates_null: true,
  }
  const measure = vi.spyOn(api, 'preview_learn').mockResolvedValue(preview)
  const save = vi.spyOn(api, 'confirm_learn').mockResolvedValue({ id: 9 })
  const wrapper = mount(PointsView)
  try {
    await flushPromises()
    await wrapper.get('tbody tr').trigger('click')
    await wrapper.findAll('button').find((item) => item.text() === 'Learn')!.trigger('click')
    const dialog = wrapper.get('[aria-labelledby="learn-title"]')
    const selects = dialog.findAll('select')
    await selects[0]!.setValue('5')
    await selects[1]!.setValue('7')
    await dialog.findAll('button').find((item) => item.text() === 'Измерить и проверить')!.trigger('click')
    await flushPromises()
    expect(measure).toHaveBeenCalledWith(preview.target)
    expect(dialog.text()).toContain('N 110.0000 м')
    expect(dialog.text()).toContain('Сейчас: N 109.0000 м')
    expect(dialog.text()).toContain('Разность: ΔN 1.0000 м')
    expect(dialog.text()).toContain('установит измеренные координаты как Null')
    expect(save).not.toHaveBeenCalled()
    await dialog.findAll('button').find((item) => item.text() === 'Установить как Null и сохранить')!.trigger('click')
    await flushPromises()
    expect(save).toHaveBeenCalledWith({ preview, accept_as_null: true })
    expect(wrapper.text()).toContain('Измерение пункта «P3» сохранено')
  } finally {
    wrapper.unmount()
  }
})

it('shows stored Null and the latest measured coordinates together', async () => {
  mock_point_and_setup()
  const load = vi.mocked(api.point_current).mockResolvedValue({
    northing: 110.012, easting: 199.993, height: 15.003, cycle_id: 7,
    measured_at: '2026-11-23T10:00:00',
  })
  const wrapper = mount(PointsView)
  try {
    await flushPromises()
    expect(load).not.toHaveBeenCalled()
    await wrapper.get('tbody tr').trigger('click')
    await flushPromises()
    expect(load).toHaveBeenCalledWith(3)
    const rows = wrapper.get('.point-coordinates').findAll('tbody tr')
    expect(rows[0]!.text()).toContain('110.0000')
    expect(rows[1]!.text()).toContain('110.0120')
    expect(wrapper.get('.point-coordinates').text()).toContain('Цикл № 7')
  } finally {
    wrapper.unmount()
  }
})

it('reads instrument height for the selected point and saves only on confirmation', async () => {
  mock_point_and_setup()
  const preview = vi.spyOn(api, 'preview_instrument_height').mockResolvedValue({
    setup_id: 5, v_dir: 1.6, instrument_height_m: 1.8,
  })
  const save = vi.spyOn(api, 'update_tps_setup').mockResolvedValue({} as never)
  const wrapper = mount(PointsView)
  try {
    await flushPromises()
    await wrapper.get('tbody tr').trigger('click')
    await wrapper.findAll('button').find((item) => item.text() === 'Высота прибора')!.trigger('click')
    const dialog = wrapper.get('[aria-labelledby="instrument-height-title"]')
    await dialog.get('select').setValue(5)
    await dialog.findAll('button').find((item) => item.text() === 'Снять угол')!.trigger('click')
    await flushPromises()
    expect(preview).toHaveBeenCalledWith(5, 3)
    expect(dialog.text()).toContain('Высота 1.800 м')
    expect(save).not.toHaveBeenCalled()
    await dialog.findAll('button').find((item) => item.text() === 'Сохранить высоту')!.trigger('click')
    await flushPromises()
    expect(save).toHaveBeenCalledWith(5, { hi: 1.8 })
  } finally {
    wrapper.unmount()
  }
})

it('shows a busy Posit To error and retries with the same selected point and setup', async () => {
  mock_point_and_setup()
  const aim = vi.spyOn(api, 'posit_to')
    .mockRejectedValueOnce(new ApiError(409, 'Instrument busy'))
    .mockResolvedValueOnce(undefined)
  const wrapper = mount(PointsView)
  try {
    await flushPromises()
    await wrapper.get('tbody tr').trigger('click')
    await wrapper.findAll('button').find((item) => item.text() === 'Навести')!.trigger('click')
    const dialog = wrapper.get('[aria-labelledby="posit-title"]')
    await dialog.get('select').setValue('5')
    const button = dialog.findAll('button').find((item) => item.text() === 'Навести')!
    await button.trigger('click')
    await flushPromises()
    expect(dialog.text()).toContain('Прибор занят. Дождитесь окончания операции.')
    await button.trigger('click')
    await flushPromises()
    expect(aim.mock.calls).toEqual([[{ setup_id: 5, point_id: 3 }], [{ setup_id: 5, point_id: 3 }]])
    expect(wrapper.text()).toContain('Тахеометр наведён на «P3»')
  } finally {
    wrapper.unmount()
  }
})
