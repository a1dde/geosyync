import { beforeEach, describe, expect, it } from 'vitest'
import {
  activate_station_session,
  deactivate_station_session,
  restore_station_session,
  station_connected,
  station_connection,
  station_name,
} from '@/api/station_session'

beforeEach(() => {
  deactivate_station_session()
  sessionStorage.clear()
})

describe('station session lifecycle', () => {
  it('keeps the active authenticated session when a route remount requests restoration', async () => {
    const active = {
      base_url: 'http://192.168.77.1:8766',
      api_base_url: 'http://192.168.77.1:8766/api/v1',
      token: 'fresh-token',
    }
    activate_station_session(active, 'Field_Node')

    await expect(restore_station_session()).resolves.toBe(true)
    expect(station_connected.value).toBe(true)
    expect(station_connection.value).toEqual(active)
    expect(station_name.value).toBe('Field_Node')
  })

  it('keeps the authenticated session after a temporary network failure event is not dispatched', async () => {
    const active = { base_url: 'http://192.168.77.1:8766', token: 'fresh-token' }
    activate_station_session(active, 'Field_Node')
    // A route-level restoration must not replace the active connection with
    // the unauthenticated endpoint stored in sessionStorage.
    await restore_station_session()
    expect(station_connected.value).toBe(true)
    expect(station_connection.value.token).toBe('fresh-token')
  })
})
