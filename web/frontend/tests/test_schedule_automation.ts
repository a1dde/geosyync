import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '@/api/client'
import ScheduleView from '@/views/schedule_view.vue'

afterEach(() => vi.restoreAllMocks())

it('shows status and start time in a collapsible schedule row', async () => {
  const next_run = '2026-11-23T10:15:00'
  const sequence = { id: 12, name: 'Perimeter', method: 1, period_seconds: 900, enabled: 1, continuously: 1,
    start_datetime: '2026-11-23T10:00:00', end_datetime: null }
  const all_sequences = [
    sequence,
    ...Array.from({ length: 1000 }, (_, index) => ({ ...sequence, id: 20 + index, name: `Schedule ${index}` })),
    { ...sequence, id: 1020, name: 'Target' },
  ]
  const list = vi.spyOn(api, 'cycle_sequences').mockImplementation(async (query) => {
    const skip = query?.skip ?? 0
    return all_sequences.filter((row) => row.name.includes(query?.search ?? ''))
      .slice(skip, skip + (query?.limit ?? 1000)) as never
  })
  vi.spyOn(api, 'cycle_sequence').mockResolvedValue(sequence as never)
  vi.spyOn(api, 'methods').mockResolvedValue([{ id: 1, name: 'Two-face' }] as never)
  vi.spyOn(api, 'groups').mockResolvedValue([])
  vi.spyOn(api, 'connections').mockResolvedValue([])
  vi.spyOn(api, 'tps_stations').mockResolvedValue([])
  vi.spyOn(api, 'cycle_sequence_groups').mockResolvedValue([])
  vi.spyOn(api, 'scheduler').mockResolvedValue([{
    sequence_id: 12, enabled: true, period_seconds: 900, last_run: '2026-11-23T10:00:00',
    last_run_is_estimate: true, next_run: next_run,
  }])
  vi.spyOn(api, 'scheduler_state').mockResolvedValue({
    armed: true, active_sequence_id: null, queued_sequence_ids: [12], next_run: next_run,
  })
  const wrapper = mount(ScheduleView, { global: { stubs: { RouterLink: RouterLinkStub } } })
  try {
    await flushPromises()
    expect(wrapper.get('.automation-details').text()).toContain('Perimeter')
    const row = wrapper.get('details')
    expect(row.get('summary').text()).toContain('10:00')
    expect(row.get('summary').text()).toContain('Включено')
    expect(row.attributes('open')).toBeUndefined()
    row.element.open = true
    await wrapper.findAll('button').find((item) => item.text() === 'Свернуть все')!.trigger('click')
    expect(row.element.open).toBe(false)
    expect(wrapper.text()).not.toContain('Тестовый обход')

    await wrapper.findAll('button').find((item) => item.text() === 'Далее')!.trigger('click')
    await flushPromises()
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 20, limit: 21 }))
    expect(wrapper.findAll('details')).toHaveLength(20)

    await wrapper.get('input[type="search"]').setValue('Target')
    await flushPromises()
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 0, search: 'Target' }))
    expect(wrapper.findAll('details')).toHaveLength(1)
    expect(wrapper.get('summary').text()).toContain('Target')
    expect(wrapper.get('.automation-details').text()).toContain('Perimeter')
  } finally {
    wrapper.unmount()
  }
})
