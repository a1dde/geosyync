import { describe, expect, it } from 'vitest'
import {
  format_system_bytes, format_system_percent, format_system_uptime,
  normalize_system_info, format_system_load, format_system_info_summary, is_system_info_payload,
} from '@/domain/system_info'

describe('system information formatting', () => {
  it('formats byte values as readable binary units', () => {
    expect(format_system_bytes(1024 ** 2)).toBe('1 МБ')
    expect(format_system_bytes(1024 ** 3)).toBe('1 ГБ')
    expect(format_system_bytes('536870912')).toBe('512 МБ')
  })

  it('formats uptime as days:hours:minutes:seconds', () => {
    expect(format_system_uptime(93784)).toBe('01:02:03:04')
    expect(format_system_uptime('60')).toBe('00:00:01:00')
  })

  it('normalizes numeric strings and wrapped command payloads', () => {
    const value = normalize_system_info({ ok: true, result: {
      runtime: { uptime_seconds: '93784', cpu_count: '4' },
      memory: { total_bytes: '1073741824', used_bytes: '536870912', available_bytes: '536870912' },
    } })
    expect(value?.runtime).toMatchObject({ uptime_seconds: 93784, cpu_count: 4 })
    expect(value?.memory).toMatchObject({ total_bytes: 1073741824 })
    expect(format_system_percent('536870912', '1073741824')).toBe('50%')
  })

  it('formats load averages and rejects malformed values', () => {
    expect(format_system_load([0.25, 0.5, 0.75])).toBe('0,25 / 0,5 / 0,75')
    expect(format_system_bytes(-1)).toBe('—')
    expect(format_system_uptime(Number.NaN)).toBe('—')
  })

  it('normalizes legacy flat host metrics and nested response envelopes', () => {
    const value = normalize_system_info({ ok: true, result: { data: {
      os: { name: 'Linux' },
      uptime_seconds: '93784',
      memory_total_bytes: '1073741824',
      memory_available_bytes: '536870912',
      disk_total_bytes: '8589934592',
      disk_free_bytes: '2147483648',
    } } })
    expect(value?.runtime).toMatchObject({ uptime_seconds: 93784 })
    expect(value?.memory).toMatchObject({ total_bytes: 1073741824, used_bytes: 536870912 })
    expect(value?.filesystem).toMatchObject({ total_bytes: 8589934592, free_bytes: 2147483648, used_bytes: 6442450944 })
  })

  it('recognizes system information payloads through supported API envelopes', () => {
    expect(is_system_info_payload({ runtime: { uptime_seconds: 10 }, memory: { total_bytes: 1024 } })).toBe(true)
    expect(is_system_info_payload({ result: { data: { filesystem: { total_bytes: 1024 } } } })).toBe(true)
    expect(is_system_info_payload({ records: [{ id: 1 }], count: 1 })).toBe(false)
  })

  it('renders the command result in readable units rather than raw bytes or seconds', () => {
    const summary = format_system_info_summary({
      os: { name: 'Linux', kernel_release: '6.1', architecture: 'aarch64', hostname: 'station' },
      runtime: { uptime_seconds: 93784, cpu_count: 4, load_average_1_5_15: [0.25, 0.5, 0.75] },
      memory: { total_bytes: 1073741824, used_bytes: 536870912, available_bytes: 536870912 },
      filesystem: { path: '/data', total_bytes: 8589934592, used_bytes: 6442450944, free_bytes: 2147483648 },
    })
    expect(summary).toContain('Время работы: 01:02:03:04')
    expect(summary).toContain('Всего: 1 ГБ')
    expect(summary).toContain('Всего: 8 ГБ')
    expect(summary).not.toContain('1073741824')
    expect(summary).not.toContain('93784')
  })
})
