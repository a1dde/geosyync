import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import KolidaPanel from '@/components/kolida_panel.vue'
import { execute_kolida_command, reset_kolida_pending, run_station_command } from '@/api/station_client'
import { station_connected, station_connection } from '@/api/station_session'

const connection = { base_url: window.location.origin, token: 'test-token' }
const device = { id: 'COM3', kind: 'tps', name: 'KTS', driver: 'kolida_kts591', enabled: true,
  options: { kolida_serial: '168726' } }
const result = { ok: true, device_id: device.id, driver: device.driver, reset: true }
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

afterEach(() => {
  station_connected.value = false
  vi.unstubAllGlobals()
})

it('confirms reset and checks the selected station before sending a single command', async () => {
  station_connected.value = true
  station_connection.value = connection
  const request = vi.fn().mockResolvedValueOnce(respond([device]))
    .mockResolvedValueOnce(respond({ leica_sessions: { COM3: { ...result, next_sequence: 4, kolida_pending: 'observation' } } }))
    .mockResolvedValueOnce(respond({ ok: true, result }))
  vi.stubGlobal('fetch', request)
  const panel = mount(KolidaPanel, { props: { devices: [device] } })
  await panel.get('select').setValue(device.id)
  const click = async (label: string) => panel.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Сбросить незавершённую команду')
  await click('Отмена')
  expect(request).not.toHaveBeenCalled()
  await click('Сбросить незавершённую команду')
  await click('Подтвердить команду')
  await flushPromises()
  expect(request).toHaveBeenCalledTimes(3)
  expect(request.mock.calls[2][0]).toMatch(/\/api\/v1\/command$/)
  expect(request.mock.calls[2][1]).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer test-token' },
    body: JSON.stringify({ action: 'reset_pending', payload: { device_id: 'COM3' } }) })
  expect(panel.text()).toContain('Незавершённая команда сброшена')
  panel.unmount()
})

it('rejects a wrong device, extra arguments and unconfirmed resets', async () => {
  const request = vi.fn().mockResolvedValueOnce(respond({ ok: true, result: { ...result, device_id: 'other' } }))
    .mockResolvedValueOnce(respond({ ok: true, result: { ...result, reset: false } }))
  vi.stubGlobal('fetch', request)
  await expect(run_station_command(connection, 'reset_pending', { device_id: 'COM3', sequence: 1 })).rejects.toThrow('не разрешён')
  for (let i = 0; i < 2; i++) await expect(reset_kolida_pending(connection, device.id)).rejects.toThrow('не подтвердила')
})

it('uses the second face tolerance only on face II and translates legacy failures', async () => {
  const step = { action: 'kolida_step', direction: 'up', step_deg: 0.1 } as const
  const reply = (angle: number) => respond({ ok: true, result: { ...result, sequence: 1, target_rad: [1, angle], error_arcsec: [1, 4] } })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(4)).mockResolvedValueOnce(reply(1))
    .mockResolvedValueOnce(respond({ detail: 'KTS-591 previous position unverified' }, 409)))
  const send = () => execute_kolida_command(connection, device.id, 1, step)
  await expect(send()).resolves.toMatchObject({ sequence: 1 })
  await expect(send()).rejects.toThrow('Некорректный')
  await expect(send()).rejects.toThrow('Сбросить незавершённую команду')
})

it('sends only the selected identifier through the Android bridge', async () => {
  const request = vi.fn((id: string) => {
    window.__geosyncStationResponse?.(id, 200, JSON.stringify({ ok: true, result }))
  })
  window.GeosyncStationBridge = { request, discover: vi.fn(), download: vi.fn() }
  try {
    await expect(reset_kolida_pending(connection, device.id)).resolves.toEqual(result)
    expect(request).toHaveBeenCalledWith(expect.any(String), connection.base_url + '/api/v1',
      connection.token, 'POST', '/command', JSON.stringify({ action: 'reset_pending', payload: { device_id: device.id } }))
  } finally {
    window.GeosyncStationBridge = undefined
    window.__geosyncStationResponse = undefined
  }
})
