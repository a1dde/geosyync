import { expect, it } from 'vitest'

import { api } from '@/api/client'
import { adopt_token_from_location, clear_operation_token } from '@/api/session'

const token = process.env.TPS_E2E_TOKEN

it.skipIf(!token)('tests a simulated TPS and reads back a saved cycle through the real API client', async () => {
  window.history.replaceState(null, '', `/sensors?auth_token=${encodeURIComponent(token!)}`)
  adopt_token_from_location()
  expect(window.location.search).toBe('')
  try {
    expect(await api.application_status()).toMatchObject({
      reachable: true, detail: { instrument: 'fake', state: 'idle', backend_reachable: true },
    })
    const stations = await api.tps_stations()
    expect(stations).toEqual([expect.objectContaining({ id: 1, connection: 13 })])
    const before = await api.measurement_cycles()
    expect(await api.test_tps_connection(13)).toEqual({ ok: true })
    expect(await api.test_tps_connection(13, true)).toEqual({ ok: true })
    expect(await api.test_tps_motion(13)).toMatchObject({ hz_dir: 0, v_dir: Math.PI / 2, s_dist: 1 })
    expect(await api.instrument_info(13)).toMatchObject({ ok: true })
    await api.posit_to({ setup_id: 1, point_id: 2 })
    expect(await api.make_measure(13)).toMatchObject({ s_dist: 1 })
    expect(await api.measurement_cycles()).toEqual(before)

    const target = { connection_id: 13, setup_id: 1, point_ids: [2] }
    expect(await api.make_cycle(1, true)).toMatchObject({
      status: 'completed', dry_run: true, cycle_id: null, measured_points: 1,
    })
    expect(await api.measurement_cycles()).toEqual(before)

    const cancelled = api.run_measurement(target)
    await expect.poll(async () => (await api.cycle_progress()).running, {
      timeout: 4000, interval: 100,
    }).toBe(true)
    expect(await api.cycle_control('cancel')).toMatchObject({ cancel_requested: true })
    expect(await cancelled).toMatchObject({ status: 'cancelled', cycle_id: null })
    expect(await api.measurement_cycles()).toEqual(before)

    const result = await api.run_measurement(target)
    expect(result).toMatchObject({ status: 'completed', measured_points: 1, dry_run: false })
    expect(result.cycle_id).not.toBeNull()
    const saved = await api.measurement_cycle(result.cycle_id!)
    const reading = saved.measurements.find((point) => point.point_name === 'P2')
    expect(reading?.displacement?.n_disp).toBeCloseTo(0.011960886, 6)
    expect(reading?.displacement?.e_disp).toBeCloseTo(-0.007078107, 6)
    expect(reading?.displacement?.H_disp).toBeCloseTo(0.003031429, 6)
    const current = await api.point_current(2)
    expect(current?.cycle_id).toBe(result.cycle_id)
    expect(current?.northing).toBeCloseTo(1010.011960886, 6)
    expect(await api.point_current(1)).toBeNull()
    expect(await api.measurement_cycles()).toHaveLength(before.length + 1)
    const replacement = await api.relay_point(2, { base_name: 3, prefix: 'P', postfix: null })
    expect(replacement.init_northing).toBe(1010)
    expect(await api.group_points(1)).toEqual([expect.objectContaining({ id: replacement.id })])
    expect(await api.group_points(2)).toEqual([expect.objectContaining({ id: replacement.id })])
    expect(await api.measurement_cycle(result.cycle_id!)).toEqual(saved)
    expect(await api.make_cycle(1, true)).toMatchObject({
      status: 'completed', dry_run: true, cycle_id: null, measured_points: 1,
    })
    await api.disconnect_tps(13)
  } finally {
    clear_operation_token()
  }
}, 35000)
