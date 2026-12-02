import { MAX_INTERVAL_SECONDS, calculate_interval_seconds, convert_seconds_to_value_unit, type IntervalUnit } from '@/domain/interval'

export type SensorPollingDraft = { independent: boolean; start: string; interval: string; unit: IntervalUnit }

export function build_sensor_polling_draft(config?: Record<string, unknown>): SensorPollingDraft {
  const polling = config?.polling as { start?: string; interval_seconds?: number } | undefined
  const date = polling?.start ? new Date(polling.start) : new Date()
  const local = Number.isNaN(date.getTime()) ? '' : new Date(
    date.getTime() - date.getTimezoneOffset() * 60000,
  ).toISOString()
  const seconds = polling?.interval_seconds ?? 60
  const interval = seconds <= MAX_INTERVAL_SECONDS ? convert_seconds_to_value_unit(seconds) : { value: seconds, unit: 's' as const }
  return {
    independent: !!polling,
    start: local ? local.slice(0, 10).split('-').reverse().join('.') + ' ' + local.slice(11, 16) : '',
    interval: String(interval.value),
    unit: interval.unit,
  }
}

export function apply_sensor_polling(config: Record<string, unknown>, draft: SensorPollingDraft): string {
  if (!draft.independent) {
    delete config.polling
    return ''
  }
  const parts = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(draft.start.trim())
  const wall_time = parts ? `${parts[3]}-${parts[2]}-${parts[1]}T${parts[4]}:${parts[5]}` : ''
  const date = new Date(wall_time)
  if (!wall_time || Number.isNaN(date.getTime()) || build_sensor_polling_draft({
    polling: { start: date.toISOString() },
  }).start !== draft.start.trim()) {
    return 'Введите время начала в формате ДД.ММ.ГГГГ ЧЧ:ММ.'
  }
  const seconds = calculate_interval_seconds(draft.interval, draft.unit)
  const interval = Math.round(seconds)
  if (!Number.isFinite(seconds) || seconds < 1 || interval > 2147483647) {
    return 'Введите интервал от 1 секунды.'
  }
  config.polling = { start: date.toISOString(), interval_seconds: interval }
  return ''
}
