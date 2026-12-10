import { shallowRef, ref } from 'vue'

export const station_output_value = shallowRef<unknown>(null)
export const station_output_title = ref('Вывод станции')
export const station_output_is_console = ref(false)

export function publish_station_output(title: string, value: unknown, console_output = false): void {
  station_output_title.value = title
  station_output_value.value = value
  station_output_is_console.value = console_output
}

export function clear_station_output(): void {
  station_output_value.value = null
  station_output_title.value = 'Вывод станции'
  station_output_is_console.value = false
}
