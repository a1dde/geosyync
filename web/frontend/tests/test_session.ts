/**
 * How a session is granted access.
 *
 * The development bypass must never apply to a production build, so the
 * production answer is pinned here rather than left to inspection.
 */
import { beforeEach, describe, expect, it } from 'vitest'

import {
  get_access_mode,
  adopt_dev_token,
  adopt_token_from_location,
  clear_operation_token,
  has_operation_token,
  get_operation_token,
  resolve_access_mode,
  set_operation_token,
} from '@/api/session'

beforeEach(() => {
  clear_operation_token()
  sessionStorage.clear()
})

describe('access mode', () => {
  it('lets a token holder in, whatever the build', () => {
    expect(resolve_access_mode(true, true)).toBe('token')
    expect(resolve_access_mode(true, false)).toBe('token')
  })

  it('lets a developer in without a token', () => {
    expect(resolve_access_mode(false, true)).toBe('dev-open')
  })

  it('blocks a production build that has no token', () => {
    expect(resolve_access_mode(false, false)).toBe('blocked')
  })

  it('reports the mode of the running build', () => {
    // The test run is a development build, so the open mode is expected here.
    expect(get_access_mode()).toBe('dev-open')

    set_operation_token('operation-token')
    expect(get_access_mode()).toBe('token')
  })
})

describe('development token', () => {
  it('never displaces a token that was handed over', () => {
    set_operation_token('from-admin-layer')

    adopt_dev_token()

    expect(get_operation_token()).toBe('from-admin-layer')
  })

  it('leaves the session without a token when none is configured', () => {
    // The development .env ships an empty value on purpose.
    adopt_dev_token()

    expect(has_operation_token()).toBe(false)
  })
})

describe('token handed over in the launch URL', () => {
  it('accepts auth_token and preserves the selected instrument route', () => {
    window.history.replaceState({}, '', '/sensors?auth_token=launch-token&keep=1')
    adopt_token_from_location()
    expect(get_operation_token()).toBe('launch-token')
    expect(window.location.pathname + window.location.search).toBe('/sensors?keep=1')
  })

  it('is adopted and kept out of the address', () => {
    // Built from the current origin: the test environment forbids navigating
    // history to another one.
    const url = `${window.location.origin}/points?token=launch-token&keep=1`
    window.history.replaceState({}, '', url)

    adopt_token_from_location(window.location)

    expect(get_operation_token()).toBe('launch-token')
    expect(window.location.search).not.toContain('token')
    expect(window.location.search).toContain('keep=1')
  })

  it('survives a reload through session storage', () => {
    set_operation_token('persisted-token')
    clear_memory_only()

    expect(get_operation_token()).toBe('persisted-token')
  })
})

/** Drop the in-memory copy, leaving storage, as a reload would. */
function clear_memory_only(): void {
  const stored = sessionStorage.getItem('geosync.operation_token')
  clear_operation_token()
  if (stored) {
    sessionStorage.setItem('geosync.operation_token', stored)
  }
}
