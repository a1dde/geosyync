/**
 * The repetition interval of a measurement sequence.
 *
 * `cycle_seq.period_seconds` stores the interval as a whole number of seconds.
 */

export type IntervalUnit = 's' | 'min' | 'h'

export const UNIT_SECONDS: Record<IntervalUnit, number> = { s: 1, min: 60, h: 3600 }

export const INTERVAL_UNITS = [['s', 'Секунды'], ['min', 'Минуты'], ['h', 'Часы']] as const

export function calculate_interval_seconds(interval_text: string, unit: IntervalUnit): number {
  const value = interval_text.trim()
  return /^\d+(?:[.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) * UNIT_SECONDS[unit] : NaN
}

export const MIN_INTERVAL_SECONDS = 1
export const MAX_INTERVAL_SECONDS = 14 * 24 * 3600

export function clamp_seconds(seconds: number): number {
  return Math.min(MAX_INTERVAL_SECONDS, Math.max(MIN_INTERVAL_SECONDS, Math.round(seconds)))
}

/** Seconds to the integer `period` value stored by the API. */
export function convert_seconds_to_period(seconds: number): number {
  return clamp_seconds(seconds)
}

/** The stored `period` back to seconds, or null when it cannot be read. */
export function convert_period_to_seconds(period: number | null | undefined): number | null {
  if (period === null || period === undefined || !Number.isFinite(period) || period <= 0) {
    return null
  }
  return Math.round(period)
}

/** The largest unit that divides the interval exactly, as the desktop picks it. */
export function prefer_unit(seconds: number): IntervalUnit {
  if (seconds >= 3600 && seconds % 3600 === 0) {
    return 'h'
  }
  if (seconds >= 60 && seconds % 60 === 0) {
    return 'min'
  }
  return 's'
}

export function convert_seconds_to_value_unit(seconds: number): { value: number; unit: IntervalUnit } {
  const total = clamp_seconds(seconds)
  const unit = prefer_unit(total)
  return { value: Math.max(1, Math.round(total / UNIT_SECONDS[unit])), unit }
}

/** Compact label for a table cell: `4 ч`, `30 мин`, `45 с`. */
export function format_period(period: number | null | undefined): string {
  const seconds = convert_period_to_seconds(period)
  if (seconds === null) {
    return '—'
  }
  const { value, unit } = convert_seconds_to_value_unit(seconds)
  return `${value} ${{ s: 'с', min: 'мин', h: 'ч' }[unit]}`
}
