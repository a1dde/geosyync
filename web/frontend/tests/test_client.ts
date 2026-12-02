/** The client talks to the backend API only, and carries the operation token. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, api } from '@/api/client'
import { clear_operation_token, set_operation_token } from '@/api/session'

interface Call {
  url: string
  init: RequestInit
}

let calls: Call[] = []

function respond(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

beforeEach(() => {
  calls = []
  clear_operation_token()
})

afterEach(() => {
  vi.unstubAllGlobals()
  clear_operation_token()
})

function stub_fetch(response: Response): void {
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return Promise.resolve(response)
  })
}

describe('api client', () => {
  it('sends the operation token as a bearer credential', async () => {
    set_operation_token('operation-token')
    stub_fetch(respond([]))

    await api.points()

    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer operation-token')
  })

  it('omits the header when no token was handed over', async () => {
    stub_fetch(respond([]))

    await api.points()

    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Authorization).toBeUndefined()
  })

  it('encodes paging, sorting and filters the way the backend expects', async () => {
    stub_fetch(respond([]))

    await api.points({
      limit: 50,
      skip: 10,
      order_by: 'base_name',
      descending: true,
      where: ['status:1', 'base_name:42'],
    })

    const url = calls[0]!.url
    expect(url).toContain('limit=50')
    expect(url).toContain('skip=10')
    expect(url).toContain('order_by=base_name')
    expect(url).toContain('descending=true')
    expect(url).toContain('where=status%3A1')
    expect(url).toContain('where=base_name%3A42')
  })

  it('turns a refusal into an error that names the reason', async () => {
    stub_fetch(respond({ detail: 'Operation token has expired' }, 401))

    const failure = await api.points().catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(ApiError)
    expect((failure as ApiError).detail).toBe('Operation token has expired')
    expect((failure as ApiError).isUnauthorised).toBe(true)
  })

  it('recognises an upstream failure of the application service', async () => {
    stub_fetch(respond({ detail: 'The application API is unreachable' }, 502))

    const failure = (await api.application_status().catch(
      (error: unknown) => error,
    )) as ApiError

    expect(failure.isUpstreamFailure).toBe(true)
    expect(failure.isUnauthorised).toBe(false)
  })

  it('flattens a validation report into one readable message', async () => {
    stub_fetch(
      respond(
        { detail: [{ loc: ['body', 'point_ids'], msg: 'must not be empty' }] },
        422,
      ),
    )

    const failure = (await api
      .run_measurement({
        connection_id: 1,
        setup_id: 2,
        point_ids: [],
      })
      .catch((error: unknown) => error)) as ApiError

    expect(failure.detail).toBe('body.point_ids: must not be empty')
  })

  it('reads the object list from the guarded backend route', async () => {
    set_operation_token('operation-token')
    stub_fetch(respond(['tunnel_a', 'dam_b']))

    const objects = await api.projects()

    expect(calls[0]!.url).toContain('/api/projects/')
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer operation-token')
    expect(objects).toEqual(['tunnel_a', 'dam_b'])
  })

  it('posts a measurement run to the backend, never to the application service', async () => {
    stub_fetch(respond({ status: 'completed', cycle_id: 7, measured_points: 1, message: '' }))

    await api.run_measurement({
      connection_id: 4,
      setup_id: 7,
      point_ids: [10],
    }, true)

    expect(calls[0]!.url).toContain('/api/measurements/run?dry_run=true')
    expect(calls[0]!.init.method).toBe('POST')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ connection_id: 4, setup_id: 7, point_ids: [10] })
  })

  it('runs a scheduled sequence through the measurements service', async () => {
    stub_fetch(respond({ status: 'completed', cycle_id: 8, measured_points: 3, message: '' }))

    await api.make_cycle(12)

    expect(calls[0]!.url).toContain('/api/measurements/run?sequence=12')
    expect(calls[0]!.init.method).toBe('POST')
  })

  it('stores a TPS orientation observation through the backend', async () => {
    stub_fetch(respond({ id: 21, hz_dir: 1, s_dist: 2, v_dir: 3, cycle_id: 4, setup_id: 5, point_id: 6 }))

    await api.create_tps_measurement({
      hz_dir: 1, s_dist: 2, v_dir: 3, cycle_id: 4, setup_id: 5, point_id: 6,
    })

    expect(calls[0]!.url).toContain('/api/tps_meas/')
    expect(calls[0]!.init.method).toBe('POST')
  })
})

describe('alignment', () => {
  it('posts the cycle and reference marks to the backend only', async () => {
    stub_fetch(respond({ cycle_id: 4, points: [], changes: null, warnings: [] }))

    await api.check_alignment({ cycle_id: 4, end_a: 1, end_b: 2, tol_mm: 5 })

    expect(calls[0]!.url).toBe('/api/alignment/check')
    expect(calls[0]!.init.method).toBe('POST')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      cycle_id: 4,
      end_a: 1,
      end_b: 2,
      tol_mm: 5,
    })
  })
})
