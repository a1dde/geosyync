export type SystemInfoRecord = Record<string, unknown>

function as_record(value: unknown): SystemInfoRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as SystemInfoRecord : null
}

function finite_number(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function first_defined(record: SystemInfoRecord, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key]
  }
  return undefined
}

/**
 * Normalize current Field_Node payloads and older/command envelopes to one UI
 * contract. The renderer must never need to know which API route produced it.
 */
export function normalize_system_info(value: unknown): SystemInfoRecord | null {
  let current_root = as_record(value)
  if (!current_root) return null

  // API, command and proxy layers have used different response envelopes.
  for (let depth = 0; depth < 5; depth += 1) {
    const nested: SystemInfoRecord | null = as_record(current_root.result)
      ?? as_record(current_root.system_info)
      ?? as_record(current_root.data)
    if (!nested) break
    const already_normalized = as_record(current_root.os) && as_record(current_root.runtime)
      && as_record(current_root.memory)
    if (already_normalized) break
    current_root = nested
  }

  const root: SystemInfoRecord = current_root
  const os = as_record(root.os) ?? as_record(root.operating_system) ?? {}
  const runtime_source = as_record(root.runtime) ?? as_record(root.process) ?? root
  const memory_source = as_record(root.memory) ?? as_record(root.ram) ?? root
  const filesystem_source = as_record(root.filesystem) ?? as_record(root.disk) ?? as_record(root.storage) ?? root

  const runtime: SystemInfoRecord = { ...runtime_source }
  const uptime = finite_number(first_defined(runtime_source, ['uptime_seconds', 'uptime_sec', 'uptime_s', 'uptime']))
  if (uptime !== null) runtime.uptime_seconds = uptime
  const cpu_count = finite_number(first_defined(runtime_source, ['cpu_count', 'cpu_count_total', 'cpus']))
  if (cpu_count !== null) runtime.cpu_count = cpu_count
  const process_id = finite_number(first_defined(runtime_source, ['pid', 'process_id']))
  if (process_id !== null) runtime.pid = process_id

  const memory: SystemInfoRecord = { ...memory_source }
  const memory_total = finite_number(first_defined(memory_source, ['total_bytes', 'memory_total_bytes', 'total']))
  const memory_available = finite_number(first_defined(memory_source, ['available_bytes', 'memory_available_bytes', 'available_bytes', 'available']))
  const memory_used = finite_number(first_defined(memory_source, ['used_bytes', 'memory_used_bytes', 'used']))
  if (memory_total !== null) memory.total_bytes = memory_total
  if (memory_available !== null) memory.available_bytes = memory_available
  if (memory_used !== null) memory.used_bytes = memory_used
  else if (memory_total !== null && memory_available !== null) memory.used_bytes = Math.max(0, memory_total - memory_available)

  const filesystem: SystemInfoRecord = { ...filesystem_source }
  const disk_total = finite_number(first_defined(filesystem_source, ['total_bytes', 'disk_total_bytes', 'total']))
  const disk_free = finite_number(first_defined(filesystem_source, ['free_bytes', 'disk_free_bytes', 'free']))
  const disk_used = finite_number(first_defined(filesystem_source, ['used_bytes', 'disk_used_bytes', 'used']))
  if (disk_total !== null) filesystem.total_bytes = disk_total
  if (disk_free !== null) filesystem.free_bytes = disk_free
  if (disk_used !== null) filesystem.used_bytes = disk_used
  else if (disk_total !== null && disk_free !== null) filesystem.used_bytes = Math.max(0, disk_total - disk_free)

  return {
    ...root,
    os,
    runtime,
    memory,
    filesystem,
    collected_at: first_defined(root, ['collected_at', 'timestamp', 'updated_at']),
  }
}

/** Return true only for payloads that contain recognizable system metrics. */
export function is_system_info_payload(value: unknown): boolean {
  let current = as_record(value)
  for (let depth = 0; current && depth < 6; depth += 1) {
    if (['os', 'operating_system', 'runtime', 'process', 'memory', 'ram', 'filesystem', 'disk', 'storage']
      .some((key) => as_record(current?.[key]) !== null)) return true
    current = as_record(current.result) ?? as_record(current.system_info) ?? as_record(current.data)
  }
  return false
}

export function format_system_bytes(value: unknown): string {
  const bytes = finite_number(value)
  if (bytes === null || bytes < 0) return '—'
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ', 'ПБ']
  let size = bytes
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return `${size.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ${units[index]}`
}

export function format_system_uptime(value: unknown): string {
  const seconds_value = finite_number(value)
  if (seconds_value === null || seconds_value < 0) return '—'
  const seconds = Math.floor(seconds_value)
  const parts = [
    Math.floor(seconds / 86400),
    Math.floor((seconds % 86400) / 3600),
    Math.floor((seconds % 3600) / 60),
    seconds % 60,
  ]
  return parts.map((part) => String(part).padStart(2, '0')).join(':')
}

export function format_system_percent(part: unknown, total: unknown): string {
  const numerator = finite_number(part)
  const denominator = finite_number(total)
  if (numerator === null || denominator === null || numerator < 0 || denominator <= 0) return '—'
  return `${Math.min(100, numerator / denominator * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`
}

export function format_system_load(value: unknown): string {
  if (!Array.isArray(value) || value.length < 3) return '—'
  const values = value.slice(0, 3).map(finite_number)
  if (values.some((item) => item === null)) return '—'
  return values.map((item) => (item as number).toLocaleString('ru-RU', { maximumFractionDigits: 2 })).join(' / ')
}

export function format_system_timestamp(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '—'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('ru-RU')
}

/** Human-readable console/output representation; raw bytes stay in the API. */
export function format_system_info_summary(value: unknown): string {
  const info = normalize_system_info(value)
  if (!info) return 'Системная информация недоступна.'
  const os = as_record(info.os) ?? {}
  const runtime = as_record(info.runtime) ?? {}
  const memory = as_record(info.memory) ?? {}
  const filesystem = as_record(info.filesystem) ?? {}
  const lines = [
    'ОПЕРАЦИОННАЯ СИСТЕМА',
    `Система: ${String(os.name ?? os.system ?? '—')}`,
    `Ядро: ${String(os.kernel_release ?? '—')}`,
    `Архитектура: ${String(os.architecture ?? '—')}`,
    `Узел: ${String(os.hostname ?? '—')}`,
    '',
    'ВРЕМЯ И ПРОЦЕССОР',
    `Время работы: ${format_system_uptime(runtime.uptime_seconds)}`,
    `CPU: ${String(runtime.cpu_count ?? '—')}`,
    `Нагрузка 1 / 5 / 15 мин: ${format_system_load(runtime.load_average_1_5_15)}`,
    '',
    'ОПЕРАТИВНАЯ ПАМЯТЬ',
    `Всего: ${format_system_bytes(memory.total_bytes)}`,
    `Используется: ${format_system_bytes(memory.used_bytes)} (${format_system_percent(memory.used_bytes, memory.total_bytes)})`,
    `Доступно: ${format_system_bytes(memory.available_bytes)} (${format_system_percent(memory.available_bytes, memory.total_bytes)})`,
    '',
    'ХРАНИЛИЩЕ',
    `Каталог: ${String(filesystem.path ?? '—')}`,
    `Всего: ${format_system_bytes(filesystem.total_bytes)}`,
    `Занято: ${format_system_bytes(filesystem.used_bytes)} (${format_system_percent(filesystem.used_bytes, filesystem.total_bytes)})`,
    `Свободно: ${format_system_bytes(filesystem.free_bytes)} (${format_system_percent(filesystem.free_bytes, filesystem.total_bytes)})`,
  ]
  return lines.join('\n')
}
