import { ref, shallowRef } from 'vue'

import {
  clear_station_connection,
  discover_station,
  load_station_connection,
  read_station_status,
  save_station_connection,
  type StationConnection,
} from '@/api/station_client'

export const station_connection = shallowRef<StationConnection>({ base_url: '', token: '' })
export const station_connected = ref(false)
export const station_name = ref('')
export const station_session_error = ref('')
export const station_session_loading = ref(false)

let restore_promise: Promise<boolean> | null = null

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
  clear_station_connection()
  station_connection.value = { base_url: '', token: '' }
  station_connected.value = false
  station_name.value = ''
  station_session_error.value = ''
  restore_promise = null
}

export async function restore_station_session(): Promise<boolean> {
  if (station_connected.value) return true
  if (restore_promise) return restore_promise
  restore_promise = (async () => {
    station_session_loading.value = true
    try {
      const saved = load_station_connection()
      if (!saved.base_url || !saved.token) return false
      const discovery = await discover_station(saved)
      const connection = { ...saved, api_base_url: discovery.api_base_url }
      await read_station_status(connection)
      activate_station_session(connection, discovery.station_name ?? discovery.station_id ?? '')
      return true
    } catch (error) {
      station_connected.value = false
      station_session_error.value = error instanceof Error ? error.message : 'Не удалось восстановить соединение.'
      return false
    } finally {
      station_session_loading.value = false
      restore_promise = null
    }
  })()
  return restore_promise
}
