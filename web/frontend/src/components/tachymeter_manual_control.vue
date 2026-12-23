<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import {
  activate_station_telescope,
  aim_station_telescope,
  park_station_telescope,
  patch_station_config,
  read_station_device_drivers,
  read_station_devices,
  type StationDevice,
  type StationDeviceDriver,
} from '@/api/station_client'
import { station_connected, station_connection } from '@/api/station_session'

const is_open = ref(false)
const devices = ref<StationDevice[]>([])
const drivers = ref<StationDeviceDriver[]>([])
const selected_device_id = ref('')
const step = ref('1')
const busy = ref(false)
const loading = ref(false)
const message = ref('')
const error = ref('')
const last_angles = ref<number[] | null>(null)

const instrument_devices = computed(() => devices.value.filter(device =>
  ['tps', 'total_station', 'leica'].includes(device.kind.toLowerCase()),
))
const selected_device = computed(() => instrument_devices.value.find(device => device.id === selected_device_id.value) ?? null)
const selected_driver = computed(() => drivers.value.find(driver => driver.key === selected_device.value?.driver) ?? null)
const capabilities = computed(() => {
  const driver = selected_driver.value
  return {
    aiming: driver?.capabilities ? driver.capabilities.supports_aiming === true : driver?.supports_aiming === true,
    activation: driver?.capabilities ? driver.capabilities.supports_activation === true : driver?.supports_activation === true,
    parking: driver?.capabilities ? driver.capabilities.supports_parking === true : driver?.supports_parking === true,
    auto_activation: driver?.capabilities
      ? driver.capabilities.supports_auto_activation === true : driver?.supports_auto_activation === true,
  }
})
const valid_step = computed(() => Number.isFinite(Number(step.value)) && Number(step.value) >= 0.001 && Number(step.value) <= 5)
const auto_activation = computed(() => selected_device.value?.options?.auto_activate === true)

watch(selected_device_id, () => {
  message.value = ''
  error.value = ''
  last_angles.value = null
})

watch(station_connected, connected => {
  if (connected) void reload()
  else {
    devices.value = []
    drivers.value = []
    selected_device_id.value = ''
  }
}, { immediate: true })

function open_remote(): void {
  is_open.value = true
  if (station_connected.value) void reload()
}

async function reload(): Promise<void> {
  if (!station_connected.value || !station_connection.value.token.trim()) return
  loading.value = true
  error.value = ''
  try {
    const [next_devices, next_drivers] = await Promise.all([
      read_station_devices(station_connection.value), read_station_device_drivers(station_connection.value),
    ])
    devices.value = next_devices
    drivers.value = next_drivers
    if (!next_devices.some(device => device.id === selected_device_id.value && device.enabled)) {
      selected_device_id.value = next_devices.find(device => device.enabled
        && ['tps', 'total_station', 'leica'].includes(device.kind.toLowerCase()))?.id ?? ''
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось загрузить тахеометры станции.'
  } finally {
    loading.value = false
  }
}

async function run_control(operation: 'left' | 'right' | 'up' | 'down' | 'activate' | 'park'): Promise<void> {
  const device = selected_device.value
  if (!station_connected.value || !device?.enabled || busy.value) return
  const is_aim = ['left', 'right', 'up', 'down'].includes(operation)
  if (is_aim && (!capabilities.value.aiming || !valid_step.value)) return
  if (operation === 'activate' && !capabilities.value.activation) return
  if (operation === 'park' && (!capabilities.value.parking
    || !window.confirm('Перевести тахеометр в положение парковки (труба вниз)?'))) return
  busy.value = true
  message.value = ''
  error.value = ''
  try {
    const delta = Number(step.value)
    const response = operation === 'activate'
      ? await activate_station_telescope(station_connection.value, device.id)
      : operation === 'park'
        ? await park_station_telescope(station_connection.value, device.id)
        : await aim_station_telescope(station_connection.value, device.id,
          operation === 'left' ? -delta : operation === 'right' ? delta : 0,
          operation === 'up' ? -delta : operation === 'down' ? delta : 0)
    const payload = response as { ok?: boolean; result?: { ok?: boolean; verified?: boolean; after_rad?: number[]; parked_downward?: boolean; robotics_activated?: boolean } } | null
    if (payload?.ok !== true || payload.result?.ok !== true) throw new Error('Field_Node не подтвердил выполнение команды.')
    if (operation === 'park' && payload.result.parked_downward !== true) throw new Error('Field_Node не подтвердил парковку тахеометра.')
    if (is_aim && payload.result.verified !== true) throw new Error('Прибор не подтвердил достижение целевого угла. Следующий шаг заблокирован.')
    if (Array.isArray(payload.result.after_rad)) last_angles.value = payload.result.after_rad
    message.value = operation === 'park' ? 'Парковка подтверждена Field_Node.'
      : operation === 'activate' ? 'Активация подтверждена Field_Node.'
        : `Выполнен и проверен один шаг ${delta}°. Для следующего шага нажмите кнопку ещё раз.`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось управлять тахеометром.'
  } finally {
    busy.value = false
  }
}

async function set_auto_activation(enabled: boolean): Promise<void> {
  const device = selected_device.value
  if (!device || busy.value) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await patch_station_config(station_connection.value, 'devices', { options: { auto_activate: enabled } }, device.id)
    devices.value = devices.value.map(item => item.id === device.id
      ? { ...item, options: { ...item.options, auto_activate: enabled } } : item)
    message.value = enabled ? 'Автоматическая активация GeoCOM включена.' : 'Автоматическая активация GeoCOM отключена.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось изменить настройку автоматической активации.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button class="btn btn-primary" type="button" @click="open_remote">
    Ручное управление
  </button>
  <Teleport to="body">
    <div v-if="is_open" class="tps-modal-backdrop" @click.self="is_open = false" @keydown.esc.window="is_open = false" tabindex="-1">
      <section class="panel tps-control-panel" role="dialog" aria-modal="true" aria-labelledby="tps-control-title">
    <div class="panel-heading">
      <h2 id="tps-control-title">Ручное управление тахеометром</h2>
      <button class="btn" type="button" aria-label="Закрыть пульт" @click="is_open = false">✕</button>
      <button class="btn" type="button" :disabled="loading || busy" @click="reload">Обновить</button>
    </div>
    <p v-if="!station_connected" class="muted" role="status">Нет активного подключения к Field_Node. Подключитесь, чтобы управлять тахеометром.</p>
    <template v-else>
    <p v-if="loading" class="muted" role="status">Загрузка конфигурации тахеометров…</p>
    <template v-else>
      <p v-if="!instrument_devices.length" class="muted">В Field_Node не настроены тахеометры.</p>
      <template v-else>
        <label>
          Тахеометр
          <select v-model="selected_device_id" :disabled="busy">
            <option v-for="device in instrument_devices" :key="device.id" :value="device.id" :disabled="!device.enabled">
              {{ device.name }} · {{ device.id }}{{ device.enabled ? '' : ' (отключён)' }}
            </option>
          </select>
        </label>
        <p v-if="selected_device" class="muted">Драйвер: {{ selected_driver?.name ?? selected_device.driver ?? 'неизвестен' }}</p>
        <label v-if="selected_device" class="auto-activation-toggle">
          <input type="checkbox" :checked="auto_activation" :disabled="busy"
            @change="set_auto_activation(($event.target as HTMLInputElement).checked)" />
          Автоматическая активация GeoCOM
        </label>
        <p v-if="selected_device && !capabilities.auto_activation" class="muted">
          Настройка сохраняется как предпочтение оператора; текущий драйвер не выполняет автоматическую активацию.
        </p>
        <label>
          Шаг одного нажатия, градусы
          <input v-model="step" type="number" min="0.001" max="5" step="0.001" inputmode="decimal" :disabled="busy" />
          <small>0,001–5°. Одно нажатие отправляет одну позиционную команду. Удержание не повторяет её.</small>
        </label>
        <div class="tps-remote-pad" aria-label="Пошаговое управление наведением">
          <span></span>
          <button class="btn" type="button" :disabled="!selected_device?.enabled || !capabilities.aiming || !valid_step || busy" aria-label="Наклон вверх" @click="run_control('up')">▲</button>
          <span></span>
          <button class="btn" type="button" :disabled="!selected_device?.enabled || !capabilities.aiming || !valid_step || busy" aria-label="Поворот влево" @click="run_control('left')">◀</button>
          <span class="remote-center">＋</span>
          <button class="btn" type="button" :disabled="!selected_device?.enabled || !capabilities.aiming || !valid_step || busy" aria-label="Поворот вправо" @click="run_control('right')">▶</button>
          <span></span>
          <button class="btn" type="button" :disabled="!selected_device?.enabled || !capabilities.aiming || !valid_step || busy" aria-label="Наклон вниз" @click="run_control('down')">▼</button>
          <span></span>
        </div>
        <div class="button-row">
          <button class="btn" type="button" :disabled="!selected_device?.enabled || !capabilities.activation || busy" @click="run_control('activate')">Активировать GeoCOM</button>
          <button class="btn btn-danger" type="button" :disabled="!selected_device?.enabled || !capabilities.parking || busy" @click="run_control('park')">Парковка</button>
        </div>
    </div>
  </Teleport>
</template>
    </template>
    <p v-if="busy" class="muted" role="status">Ожидание подтверждения от тахеометра…</p>
    <p v-if="message" class="notice" role="status">{{ message }}</p>
    <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
    <dl v-if="last_angles" class="station-context">
      <dt>Последний подтверждённый Hz</dt><dd>{{ last_angles[0].toFixed(6) }} рад</dd>
      <dt>Последний подтверждённый V</dt><dd>{{ last_angles[1].toFixed(6) }} рад</dd>
    </dl>
  </section>
</template>

<style scoped>
.tps-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: grid;
  place-items: center;
  padding: 20px;
  overflow: auto;
  background: rgb(10 20 30 / 55%);
}
.tps-modal-backdrop :deep(.tps-control-panel) {
  width: min(100%, 560px);
  max-height: min(90vh, 900px);
  overflow: auto;
  box-shadow: 0 20px 70px rgb(0 0 0 / 30%);
}
.tps-control-panel { display: grid; gap: 12px; min-width: 0; }
.tps-control-panel label { display: grid; gap: 6px; }
.tps-control-panel input, .tps-control-panel select { width: 100%; min-width: 0; }
.tps-control-panel small { color: var(--text-secondary); }
.panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.panel-heading h2 { margin: 0; }
.panel-heading button { margin-left: auto; }
.auto-activation-toggle { display: flex !important; align-items: center; gap: 10px !important; }
.auto-activation-toggle input { width: auto; }
.tps-remote-pad { display: grid; grid-template-columns: repeat(3, minmax(48px, 1fr)); gap: 8px; width: min(100%, 260px); margin: 0 auto; align-items: center; }
.tps-remote-pad .btn { min-height: 52px; font-size: 20px; touch-action: manipulation; }
.remote-center { text-align: center; font-size: 22px; color: var(--text-secondary); }
.btn-danger { background: var(--danger, #a83232); color: white; }
</style>
