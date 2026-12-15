import { ref, shallowRef } from 'vue'

import {
  clear_station_connection,
  load_station_connection,
  save_station_connection,
  type StationConnection,
} from '@/api/station_client'

export const station_connection = shallowRef<StationConnection>({ base_url: '', token: '' })
export const station_connected = ref(false)
export const station_name = ref('')
export const station_session_error = ref('')
export const station_session_loading = ref(false)

let restore_promise: Promise<boolean> | null = null

if (typeof window !== 'undefined') {
  window.addEventListener('geosync:station-unauthorized', deactivate_station_session)
}

export function activate_station_session(connection: StationConnection, name = ''): void {
  station_connection.value = { ...connection }
  station_name.value = name
  station_connected.value = true
  station_session_error.value = ''
  try {
    save_station_connection(station_connection.value)
  } catch {
    station_session_error.value = 'Соединение активно, но WebView не смог сохранить его для восстановления.'
  }
}

export function deactivate_station_session(): void {
  const endpoint = station_connection.value
  if (endpoint.base_url) {
    try { save_station_connection({ ...endpoint, token: '' }) } catch { clear_station_connection() }
  } else {
    clear_station_connection()
  }
  station_connection.value = { ...endpoint, token: '' }
  station_connected.value = false
  station_name.value = ''
  station_session_error.value = ''
  restore_promise = null
}

export async function restore_station_session(): Promise<boolean> {
  // Route components may call this again when they are mounted. An already
  // authenticated in-memory session belongs to the application, not a route,
  // and must survive navigation without re-reading storage.
  if (station_connected.value && station_connection.value.token.trim()) return true

  // Restoring an endpoint must never restore an authenticated session.
  // Keep the address available for convenience, but require a fresh token.
  if (restore_promise) return restore_promise
  restore_promise = Promise.resolve(false).finally(() => {
    try {
      const saved = load_station_connection()
      station_connection.value = { ...saved, token: '' }
    } catch {
      station_connection.value = { base_url: '', token: '' }
      station_session_error.value = 'Не удалось прочитать сохранённый адрес станции.'
    }
    station_connected.value = false
    station_name.value = ''
    station_session_loading.value = false
    restore_promise = null
  })
  return restore_promise
}

