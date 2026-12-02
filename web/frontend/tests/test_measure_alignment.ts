/** The Alignment panel of the Measure screen: the button and what it sends. */
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, api } from '@/api/client'
import type { AlignmentResponse } from '@/api/types'
import MeasureView from '@/views/measure_view.vue'
import CycleProgress from '@/components/cycle_progress.vue'

const POINTS = [
  { id: 1, name: 'A', decrease_cycle: null },
  { id: 2, name: 'B', decrease_cycle: null },
  { id: 3, name: 'M1', decrease_cycle: null },
  { id: 4, name: 'M retired', decrease_cycle: 6 },
]

const ANSWER: AlignmentResponse = {
  cycle_id: 7,
  baseline_cycle_id: null,
  end_a: 1,
  end_b: 2,
  length_m: 100,
  tol_m: 0.005,
  alpha: 0.05,
  full_covariance: true,
  sigma0: 1.02,
  dof: 3,
  max_abs_offset_m: 0.008,
  n_significant: 1,
  n_out_of_tolerance: 1,
  points: [
    {
      point_id: 3, name: 'M1', station_m: 50, offset_m: 0.008, sigma_m: 0.0014,
      u: 5.7, p_value: 0, significant: true, out_of_tolerance: true,
    },
  ],
  changes: null,
  warnings: [],
}

beforeEach(() => {
  sessionStorage.clear()
  vi.restoreAllMocks()
  vi.spyOn(api, 'connections').mockResolvedValue([{ id: 13, name: 'Тахеометры', enabled: 1 }] as never)
  vi.spyOn(api, 'tps_stations').mockResolvedValue([
    { id: 5, connection: 13, pts_id: 1, zerodir: 0, setup_pnt: { name: 'A' } },
    { id: 6, connection: 13, pts_id: 2, zerodir: null, setup_pnt: { name: 'B' } },
  ] as never)
  vi.spyOn(api, 'points').mockImplementation(async (query) =>
    POINTS.filter((point) => point.name.includes(query?.search ?? '')) as never,
  )
  vi.spyOn(api, 'groups').mockResolvedValue([{ id: 8, name: 'Основная' }, { id: 9, name: 'Дополнительная' }])
  vi.spyOn(api, 'group_points').mockImplementation(async (record_id) =>
    (record_id === 8 ? POINTS : [POINTS[1], POINTS[2]]) as never)
  vi.spyOn(api, 'tps_cycle_history').mockResolvedValue([
    { id: 7, date: '2026-11-03T10:00:00' },
    { id: 6, date: '2026-11-02T10:00:00' },
  ])
  vi.spyOn(api, 'application_status').mockResolvedValue({ reachable: true, detail: {} } as never)
  vi.spyOn(api, 'cycle_observations').mockResolvedValue([])
  vi.spyOn(api, 'cycle_progress').mockResolvedValue({ running: false } as never)
})

async function mount_view() {
  const wrapper = mount(MeasureView, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  return wrapper
}

function button(wrapper: Awaited<ReturnType<typeof mount_view>>) {
  return wrapper.findAll('button').find((b) => b.text().includes('Проверить створность'))!
}

it('keeps pause, resume and stop in fixed positions', async () => {
  const running = {
    running: true, total: 3, done: 1, current: 'M1', paused: false,
    failed: [], skipped: [], retry_requested: false, cancel_requested: false,
  }
  vi.mocked(api.cycle_progress).mockResolvedValue(running)
  const control = vi.spyOn(api, 'cycle_control')
    .mockResolvedValueOnce({ ...running, paused: true })
    .mockResolvedValueOnce(running)
    .mockResolvedValueOnce({ ...running, cancel_requested: true })
  const wrapper = mount(CycleProgress)
  try {
    await flushPromises()
    expect(wrapper.findAll('button').slice(0, 3).map((button) => button.text()))
      .toEqual(['Пауза', 'Продолжить', 'Остановить'])
    await wrapper.findAll('button')[0]!.trigger('click')
    await flushPromises()
    expect(wrapper.findAll('button')[0]!.attributes('disabled')).toBeDefined()
    await wrapper.findAll('button')[1]!.trigger('click')
    await flushPromises()
    await wrapper.findAll('button')[2]!.trigger('click')
    await flushPromises()
    expect(control.mock.calls).toEqual([['pause'], ['resume'], ['cancel']])
    expect(wrapper.findAll('button').slice(0, 3).map((button) => button.text()))
      .toEqual(['Пауза', 'Продолжить', 'Остановить'])
  } finally {
    wrapper.unmount()
  }
})

it('stops polling progress on a failed request and resumes only on retry', async () => {
  const progress = vi.spyOn(api, 'cycle_progress').mockRejectedValue(new ApiError(502, 'Unavailable'))
  vi.useFakeTimers()
  try {
    const wrapper = await mount_view()
    expect(progress).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10000)
    expect(progress).toHaveBeenCalledTimes(1)
    await wrapper.findAll('button').find((item) => item.text() === 'Повторить проверку')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(progress).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  } finally {
    vi.useRealTimers()
  }
})

describe('Measure → Alignment', () => {
  it('offers the button, disabled until cycle and two different marks are chosen', async () => {
    const wrapper = await mount_view()
    expect(button(wrapper).exists()).toBe(true)
    expect(button(wrapper).attributes('disabled')).toBeDefined()

    // Selects in order: cycle, mark A, mark B, compared cycle.
    const selects = wrapper.findAll('.alignment select')
    await selects[0]!.setValue(7)
    await selects[1]!.setValue(1)
    await selects[2]!.setValue(1)
    expect(button(wrapper).attributes('disabled')).toBeDefined() // same mark twice

    await selects[2]!.setValue(2)
    expect(button(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('sends millimetres to the backend and shows the offsets', async () => {
    const check = vi.spyOn(api, 'check_alignment').mockResolvedValue(ANSWER)
    const wrapper = await mount_view()
    const selects = wrapper.findAll('.alignment select')
    await selects[0]!.setValue(7)
    await selects[1]!.setValue(1)
    await selects[2]!.setValue(2)
    await wrapper.find('.alignment input[type=number]').setValue(5)

    await button(wrapper).trigger('click')
    await flushPromises()

    expect(check).toHaveBeenCalledWith({
      cycle_id: 7, end_a: 1, end_b: 2, tol_mm: 5, baseline_cycle_id: null,
    })
    expect(wrapper.text()).toContain('За допуском')
    expect(wrapper.text()).toContain('8.00') // 0.008 m shown in mm
    await wrapper.find('.alignment input[type=number]').setValue(10)
    expect(wrapper.text()).not.toContain('За допуском')
    wrapper.unmount()
  })

  it('discards an alignment result when the parameters change during the request', async () => {
    let finish!: (answer: AlignmentResponse) => void
    vi.spyOn(api, 'check_alignment').mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const wrapper = await mount_view()
    try {
      const selects = wrapper.findAll('.alignment select')
      await selects[0]!.setValue(7)
      await selects[1]!.setValue(1)
      await selects[2]!.setValue(2)
      await button(wrapper).trigger('click')
      await selects[0]!.setValue(6)
      finish(ANSWER)
      await flushPromises()
      expect(wrapper.text()).not.toContain('За допуском')
      expect(button(wrapper).attributes('disabled')).toBeUndefined()
    } finally {
      wrapper.unmount()
    }
  })

  it('compares with a cycle picked from the list', async () => {
    const check = vi.spyOn(api, 'check_alignment').mockResolvedValue(ANSWER)
    const wrapper = await mount_view()
    const selects = wrapper.findAll('.alignment select')
    await selects[0]!.setValue(7)
    await selects[1]!.setValue(1)
    await selects[2]!.setValue(2)
    await selects[3]!.setValue(6)

    await button(wrapper).trigger('click')
    await flushPromises()

    expect(check).toHaveBeenCalledWith({
      cycle_id: 7, end_a: 1, end_b: 2, tol_mm: null, baseline_cycle_id: 6,
    })
  })
})

describe('Measure → run', () => {
  it('runs the selected schedule in both modes and only opens saved history', async () => {
    const sequence = { id: 12, name: 'Периметр', method: 2, start_datetime: '2026-11-30T15:30:00' }
    vi.spyOn(api, 'cycle_sequences').mockResolvedValue([sequence] as never)
    vi.spyOn(api, 'cycle_sequence').mockResolvedValue(sequence as never)
    vi.spyOn(api, 'cycle_sequence_groups').mockResolvedValue([{ id: 1, name: 'Опоры' }])
    vi.spyOn(api, 'methods').mockResolvedValue([{ id: 2, name: 'face_i,abort' }])
    vi.spyOn(api, 'scheduler').mockResolvedValue([{ sequence_id: 12, setup_id: 5, station_label: 'A · TPS' }] as never)
    const run = vi.spyOn(api, 'make_cycle').mockResolvedValue({
      status: 'completed', cycle_id: null, measured_points: 0, message: '',
      dry_run: true, failed: ['B'], skipped: [],
    })
    const details = vi.spyOn(api, 'measurement_cycle').mockResolvedValue({
      cycle_id: 7, date: '2026-11-03T10:00:00', setup: null, measurements: [], meteo_observation_id: null,
    })
    const wrapper = await mount_view()
    expect(run).not.toHaveBeenCalled()
    await wrapper.get('select').setValue(12)
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Тестовый обход')!.trigger('click')
    await flushPromises()
    expect(run).toHaveBeenCalledWith(12, true)
    expect(wrapper.get('.outcome').text()).toContain('Не измерены: B')
    expect(details).not.toHaveBeenCalled()
    run.mockResolvedValue({ status: 'completed', cycle_id: 7, measured_points: 2, message: '',
      dry_run: false, failed: [], skipped: [],
    })
    await wrapper.findAll('button').find((b) => b.text() === 'Внеочередной обход')!.trigger('click')
    await flushPromises()
    expect(run).toHaveBeenLastCalledWith(12, false)
    expect(details).toHaveBeenCalledWith(7)
    await wrapper.findAll('button').find((button) => button.text() === 'Открыть результат')!.trigger('click')
    await flushPromises()
    await wrapper.findAll('#cycle-history li button').find((button) => button.text().includes('№ 6'))!.trigger('click')
    await flushPromises()
    expect(details).toHaveBeenLastCalledWith(6)
    wrapper.unmount()
  })
})

it('shows saved sensor values in cycle history using the operator labels', async () => {
  vi.spyOn(api, 'measurement_cycle').mockResolvedValue({
    cycle_id: 7, date: '2026-11-03T10:00:00', setup: null, measurements: [], meteo_observation_id: null,
  })
  const observations = vi.mocked(api.cycle_observations).mockResolvedValue([{ id: 21, sensor: 4 }])
  const values = vi.spyOn(api, 'observation_values').mockResolvedValue([
    { id: 32, seq_num: 1, val_name: 5, val_float: 0, val_int: null, val_text: null },
  ])
  vi.spyOn(api, 'observation_names').mockResolvedValue([{ id: 5, name: 'temperature_c' }])
  vi.spyOn(api, 'sensors').mockResolvedValue([{ id: 4, name: 'Метеостанция' }] as never)

  const wrapper = await mount_view()
  await wrapper.findAll('button').find((button) => button.text() === 'История')!.trigger('click')
  await flushPromises()
  await wrapper.findAll('#cycle-history li button').find((button) => button.text().includes('№ 7'))!.trigger('click')
  await flushPromises()

  expect(observations).toHaveBeenCalledWith(7)
  expect(values).toHaveBeenCalledWith(21)
  const row = wrapper.get('.readings tbody tr')
  expect(row.findAll('td').map((cell) => cell.text())).toEqual(['Метеостанция', 'Температура, °C', '0'])
  wrapper.unmount()
})

it('runs a bookmarked schedule with the common test button', async () => {
  vi.spyOn(api, 'cycle_sequences').mockResolvedValue([])
  vi.spyOn(api, 'scheduler').mockResolvedValue([{ sequence_id: 12, setup_id: 5, station_label: 'A · TPS' }] as never)
  vi.spyOn(api, 'cycle_sequence').mockResolvedValue({ id: 12, name: 'Периметр', method: 2 } as never)
  vi.spyOn(api, 'cycle_sequence_groups').mockResolvedValue([{ id: 1, name: 'Опоры' }])
  vi.spyOn(api, 'methods').mockResolvedValue([{ id: 2, name: 'face_i,abort' }])
  const run = vi.spyOn(api, 'make_cycle').mockResolvedValue({
    status: 'completed', cycle_id: null, measured_points: 2, message: '', dry_run: true,
    failed: [], skipped: [],
  })
  const manual = vi.spyOn(api, 'run_measurement')
  const wrapper = mount(MeasureView, { props: { record_id: 12 }, global: { stubs: { RouterLink: true } } })
  try {
    await flushPromises()
    expect(wrapper.text()).toContain('Периметр')
    expect(wrapper.text()).toContain('Опоры')
    expect(wrapper.find('.point-list').exists()).toBe(false)
    await wrapper.findAll('button').find((item) => item.text() === 'Тестовый обход')!.trigger('click')
    await flushPromises()
    expect(run).toHaveBeenCalledWith(12, true)
    expect(manual).not.toHaveBeenCalled()
    expect(wrapper.get('.outcome').text()).toContain('Тестовый обход без записи')
  } finally {
    wrapper.unmount()
  }
})
