import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  load_station_connection,
  save_station_connection,
  station_request,
  type StationConnection,
} from '../src/api/station_client'
import { activate_station_session, station_connected, station_connection } from '../src/api/station_session'

const endpoint = window.location.origin

afterEach(() => {
  sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('station Bearer authentication', () => {
  it('never restores a token from a legacy saved session', () => {
    sessionStorage.setItem('geosync.station_connection', JSON.stringify({
      base_url: endpoint, api_base_url: `${endpoint}/api/v1`, token: 'old-secret',
    }))

    expect(load_station_connection()).toEqual({
      base_url: endpoint, api_base_url: `${endpoint}/api/v1`, token: '',
    })
    expect(sessionStorage.getItem('geosync.station_connection')).not.toContain('old-secret')
  })

  it('saves the endpoint without persisting the supplied token', () => {
    save_station_connection({ base_url: endpoint, token: 'never-store-me' })
    expect(sessionStorage.getItem('geosync.station_connection')).not.toContain('never-store-me')
    expect(load_station_connection().token).toBe('')
  })

  it('rejects every API request, including discovery, before network access without a token', async () => {
    const fetch_spy = vi.spyOn(globalThis, 'fetch')
    const connection: StationConnection = { base_url: endpoint, token: '  ' }

    await expect(station_request(connection, '/api/v1/discovery')).rejects.toThrow('Bearer-токен')
    expect(fetch_spy).not.toHaveBeenCalled()
  })

  it('sends Authorization on discovery requests too', async () => {
    const fetch_spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ station_id: 'test', api_base_url: `${endpoint}/api/v1` }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ))
    await station_request({ base_url: endpoint, token: ' fresh-secret ' }, '/api/v1/discovery')

    expect(fetch_spy).toHaveBeenCalledTimes(1)
    expect(fetch_spy.mock.calls[0]?.[1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: 'Bearer fresh-secret' }),
    })
  })

  it('invalidates the active session after an HTTP 401 so reconnect requires a new token', async () => {
    const connection: StationConnection = { base_url: endpoint, token: 'session-secret' }
    activate_station_session(connection, 'Test station')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ detail: 'unauthorized' }), { status: 401 },
    ))

    await expect(station_request(connection, '/api/v1/status')).rejects.toMatchObject({ status: 401 })
    expect(station_connected.value).toBe(false)
    expect(station_connection.value.token).toBe('')
    expect(sessionStorage.getItem('geosync.station_connection')).not.toContain('session-secret')
  })

})
