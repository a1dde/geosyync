import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  delete_station_measurements: vi.fn(),
  run_station_command: vi.fn(),
}))

vi.mock('@/api/station_client', async (import_original) => {
  const actual = await import_original<typeof import('@/api/station_client')>()
  return { ...actual, ...mocks }
})

import StationMaintenancePanel from '@/components/station_maintenance_panel.vue'
import { station_connected, station_connection, deactivate_station_session } from '@/api/station_session'

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('confirm', vi.fn(() => true))
  station_connection.value = { base_url: 'http://192.168.77.1:8766', token: 'fresh-token' }
  station_connected.value = true
  mocks.delete_station_measurements.mockResolvedValue({ ok: true })
  mocks.run_station_command.mockResolvedValue({ ok: true })
})

describe('station maintenance actions', () => {
  it('shows both maintenance actions in the connected mobile station UI', () => {
    const wrapper = mount(StationMaintenancePanel)
    expect(wrapper.text()).toContain('Удалить все Measurements')
    expect(wrapper.text()).toContain('Очистить логи')
    wrapper.unmount()
  })

  it('deletes all measurements through the authenticated station API', async () => {
    const wrapper = mount(StationMaintenancePanel)
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(mocks.delete_station_measurements).toHaveBeenCalledWith({
      base_url: 'http://192.168.77.1:8766', token: 'fresh-token',
    })
    expect(wrapper.text()).toContain('Все Measurements удалены.')
    wrapper.unmount()
  })

  it('clears station logs through the authenticated command API', async () => {
    const wrapper = mount(StationMaintenancePanel)
    await wrapper.findAll('button')[1]!.trigger('click')
    await flushPromises()
    expect(mocks.run_station_command).toHaveBeenCalledWith({
      base_url: 'http://192.168.77.1:8766', token: 'fresh-token',
    }, 'clear_logs', {})
    expect(wrapper.text()).toContain('Журналы станции очищены.')
    wrapper.unmount()
  })
})

afterEach(() => {
  deactivate_station_session()
  vi.unstubAllGlobals()
})
