import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import ManualControl from '@/components/tachymeter_manual_control.vue'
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
  const request = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/config/devices')) return respond([device])
    if (url.endsWith('/devices/drivers')) return respond([])
    if (url.endsWith('/status')) return respond({ leica_sessions: { COM3: { ...result, kolida_pending: 'observation' } } })
    if (url.endsWith('/face')) return respond({ ok: true, result: { face: 'face_i' } })
    if (init.method === 'POST') return respond({ ok: true, result })
    throw Error(url)
  })
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true))
  const panel = mount(ManualControl, { global: { stubs: { teleport: true } } })
  await flushPromises()
  const click = async (label: string) => panel.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Ручное управление')
  await flushPromises()
  const posts = () => request.mock.calls.filter(([, init]) => init.method === 'POST')
  await click('Сбросить незавершённую команду')
  expect(posts()).toHaveLength(0)
  await click('Сбросить незавершённую команду')
  await flushPromises()
  expect(posts()).toHaveLength(1)
  expect(posts()[0][0]).toMatch(/\/api\/v1\/tps\/COM3\/reset-pending$/)
  expect(posts()[0][1].headers).toMatchObject({ Authorization: 'Bearer test-token' })
  expect(panel.text()).toContain('Команда сброшена')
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
