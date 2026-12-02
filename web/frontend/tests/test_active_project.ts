/** The selected object is a label for the session, remembered across reloads. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { active_project, clear_project, select_project } from '@/state/active_project'

beforeEach(() => {
  clear_project()
  sessionStorage.clear()
})

describe('active project', () => {
  it('starts unset', () => {
    expect(active_project.value).toBe('')
  })

  it('remembers the chosen object', () => {
    select_project('tunnel_a')

    expect(active_project.value).toBe('tunnel_a')
    expect(sessionStorage.getItem('geosync.active_project')).toBe('tunnel_a')
  })

  it('replaces a previous choice', () => {
    select_project('tunnel_a')
    select_project('dam_b')

    expect(active_project.value).toBe('dam_b')
  })

  it('clears the choice and its stored copy', () => {
    select_project('tunnel_a')

    clear_project()

    expect(active_project.value).toBe('')
    expect(sessionStorage.getItem('geosync.active_project')).toBeNull()
  })

  it('survives storage being unavailable', () => {
    const storage_write_spy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('storage disabled')
      })

    expect(() => select_project('tunnel_a')).not.toThrow()
    expect(active_project.value).toBe('tunnel_a')

    storage_write_spy.mockRestore()
  })
})
