/**
 * The scheduler reads `cycle_seq.period_seconds` as a whole number of seconds.
 */
import { describe, expect, it } from 'vitest'

import {
  MAX_INTERVAL_SECONDS,
  format_period,
  convert_period_to_seconds,
  prefer_unit,
  convert_seconds_to_period,
  convert_seconds_to_value_unit,
} from '@/domain/interval'

describe('cycle interval', () => {
  it('stores four hours as seconds', () => {
    expect(convert_seconds_to_period(4 * 3600)).toBe(4 * 3600)
  })

  it('stores an interval longer than a day', () => {
    expect(convert_seconds_to_period(36 * 3600)).toBe(36 * 3600)
  })

  it('reads a stored period back', () => {
    expect(convert_period_to_seconds(4 * 3600)).toBe(4 * 3600)
    expect(convert_period_to_seconds(36 * 3600)).toBe(36 * 3600)
  })

  it('survives a round trip at every scale', () => {
    for (const seconds of [1, 45, 60, 90, 3600, 5400, 86400, MAX_INTERVAL_SECONDS]) {
      expect(convert_period_to_seconds(convert_seconds_to_period(seconds))).toBe(seconds)
    }
  })

  it('clamps an interval outside the practical bounds', () => {
    expect(convert_period_to_seconds(convert_seconds_to_period(0))).toBe(1)
    expect(convert_period_to_seconds(convert_seconds_to_period(MAX_INTERVAL_SECONDS + 1))).toBe(
      MAX_INTERVAL_SECONDS,
    )
  })

  it('picks the largest exact unit', () => {
    expect(prefer_unit(7200)).toBe('h')
    expect(prefer_unit(5400)).toBe('min')
    expect(prefer_unit(45)).toBe('s')
    expect(convert_seconds_to_value_unit(5400)).toEqual({ value: 90, unit: 'min' })
  })

  it('labels a period instead of showing a fake timestamp', () => {
    expect(format_period(4 * 3600)).toBe('4 ч')
    expect(format_period(30 * 60)).toBe('30 мин')
    expect(format_period(45)).toBe('45 с')
  })

  it('does not invent a period it cannot read', () => {
    expect(format_period(null)).toBe('—')
    expect(convert_period_to_seconds(0)).toBeNull()
    expect(convert_period_to_seconds(Number.NaN)).toBeNull()
  })
})
