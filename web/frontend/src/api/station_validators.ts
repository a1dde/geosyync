import type { DiscoveredStation, StationCycleRunResponse } from './station_types'

const STATION_API_PREFIX = '/api/v1'

export function _validate_api_base_url(api_base_url: string, base_url: string): string {
  let parsed_url: URL
  try {
    parsed_url = new URL(api_base_url)
  } catch {
    throw new Error('Станция вернула некорректный api_base_url.')
  }
  const root_url = new URL(base_url)
  const path = parsed_url.pathname.replace(/\/+$/, '')
  if (!['http:', 'https:'].includes(parsed_url.protocol)
    || parsed_url.origin !== root_url.origin
    || parsed_url.username
    || parsed_url.password
    || !path.endsWith(STATION_API_PREFIX)
    || parsed_url.search
    || parsed_url.hash) {
    throw new Error('api_base_url станции не соответствует адресу подключения.')
  }
  return `${parsed_url.origin}${path}`
}


export function _is_discovered_station(candidate: unknown): candidate is DiscoveredStation {
  if (typeof candidate !== 'object' || candidate === null) return false
  const station = candidate as Record<string, unknown>
  return typeof station.service_name === 'string'
    && typeof station.host === 'string'
    && typeof station.port === 'number'
    && Number.isInteger(station.port)
    && station.port > 0
    && station.port <= 65535
    && station.base_url === `http://${station.host}:${station.port}`
    && (station.station_id === undefined || typeof station.station_id === 'string')
    && (station.station_name === undefined || typeof station.station_name === 'string')
    && (station.api_version === undefined || typeof station.api_version === 'string')
    && (station.api_available === undefined || typeof station.api_available === 'boolean')
}

export function _validate_station_id(value: string, label: string): string {
  if (!value.trim() || value === '.' || value === '..' || value.includes('/') || value.includes('\\')
    || /[\u0000-\u001f]/.test(value)) {
    throw new Error(`${label} содержит неподдерживаемые символы.`)
  }
  return encodeURIComponent(value)
}


export function is_valid_step_result(result: Record<string, unknown>): boolean {
  const errors = result.error_arcsec
  if (!Array.isArray(errors) || errors.length !== 2 || !errors.every(Number.isFinite)) return false
  const target = result.target_rad
  if (Array.isArray(target) && target.length === 2 && target.every(Number.isFinite)
    && target[1] > Math.PI && target[1] < 2 * Math.PI) {
    return Math.abs(errors[0]) <= 2 && Math.abs(errors[1]) <= 4.1
  }
  return Math.hypot(...errors) <= 2
}

