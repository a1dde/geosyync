<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import {
  kolida_recovery_action, kolida_unlock_motion, execute_kolida_command, is_kolida_device, read_kolida_sequence,
  activate_station_telescope,
  aim_station_telescope,
  position_station_telescope,
  park_station_telescope,
  read_station_telescope_face,
  set_station_telescope_face,
  reset_station_telescope_pending,
  read_station_status,
  patch_station_config,
  read_station_device_drivers,
  read_station_devices,
  choose_default_tps_device,
  type StationDevice,
  type StationDeviceDriver,
} from '@/api/station_client'
import { station_connected, station_connection } from '@/api/station_session'

defineProps<{ disabled?: boolean }>()
const is_open = ref(false)
const devices = ref<StationDevice[]>([])
const drivers = ref<StationDeviceDriver[]>([])
const selected_device_id = ref('')
const step = ref('1')
const target_hz = ref('0')
const target_v = ref('0')
const busy = ref(false)
const loading = ref(false)
const message = ref('')
const error = ref('')
const last_angles = ref<number[] | null>(null)
const current_face = ref<'face_i' | 'face_ii' | null>(null)
const face_loading = ref(false)
const pending_command = ref(false)

const instrument_devices = computed(() => devices.value.filter(device =>
  ['tps', 'total_station', 'leica', 'kolida'].includes(device.kind.toLowerCase()),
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
const valid_absolute_target = computed(() => {
  const hz = Number(target_hz.value), v = Number(target_v.value)
  const max_v = selected_device.value && is_kolida_device(selected_device.value) ? 360 : 180
  return Number.isFinite(hz) && Number.isFinite(v) && hz >= 0 && hz < 360 && v >= 0 && v < max_v
})
const auto_activation = computed(() => selected_device.value?.options?.auto_activate === true)

watch(selected_device_id, () => {
  message.value = ''
  error.value = ''
  last_angles.value = null
  current_face.value = null
  if (!loading.value && selected_device_id.value && station_connected.value) {
    void refresh_face()
    void refresh_pending_status()
  }
})

watch(station_connected, connected => {
  if (connected && is_open.value) void reload()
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

async function refresh_pending_status(): Promise<void> {
  const device = selected_device.value
  if (!station_connected.value || !device) { pending_command.value = false; return }
  const station_status = await read_station_status(station_connection.value)
  const sessions = station_status.leica_sessions as Record<string, Record<string, unknown>> | undefined
  const active_session = sessions?.[device.id]
  pending_command.value = Boolean(active_session?.kolida_pending || active_session?.motion_stop_required
    || active_session?.reset_available)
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
      selected_device_id.value = choose_default_tps_device(next_devices, selected_device_id.value)
    }
    await refresh_pending_status()
    await refresh_face()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось загрузить тахеометры станции.'
  } finally {
    loading.value = false
  }
}

async function refresh_face(): Promise<void> {
  const device = selected_device.value
  if (!station_connected.value || !device?.enabled || face_loading.value || busy.value) return
  face_loading.value = true
  try {
    const response = await read_station_telescope_face(station_connection.value, device.id)
    current_face.value = response.result.face
    if (Array.isArray(response.result.angles_rad)) last_angles.value = response.result.angles_rad
  } catch (cause) {
    current_face.value = null
    error.value = cause instanceof Error ? cause.message : 'Не удалось определить Face тахеометра.'
  } finally {
    face_loading.value = false
  }
}

async function change_face(face: 'face_i' | 'face_ii'): Promise<void> {
  const device = selected_device.value
  if (!station_connected.value || !device?.enabled || busy.value || current_face.value === face) return
  busy.value = true
  message.value = ''
  error.value = ''
  try {
    const response = await set_station_telescope_face(station_connection.value, device.id, face)
    if (response?.ok !== true || response.result?.face !== face) throw new Error('Field_Node не подтвердил переключение Face.')
    current_face.value = face
    if (Array.isArray(response.result.angles_rad)) last_angles.value = response.result.angles_rad
    message.value = `Тахеометр переключён на Face ${face === 'face_i' ? 'I' : 'II'}.`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось переключить Face тахеометра.'
  } finally {
    busy.value = false
    await refresh_face()
    await refresh_pending_status()
  }
}

async function run_control(operation: 'left' | 'right' | 'up' | 'down' | 'activate' | 'park'): Promise<void> {
  const device = selected_device.value
  if (!station_connected.value || !device?.enabled || busy.value) return
  const is_aim = ['left', 'right', 'up', 'down'].includes(operation)
  if (is_aim && (!capabilities.value.aiming || !valid_step.value)) return
  if (operation === 'activate' && !capabilities.value.activation) return
  if (operation === 'park' && (!capabilities.value.parking
    || !window.confirm('Повернуть тахеометр в нулевые угловые координаты Hz=0°, V=0°?'))) return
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
    message.value = operation === 'park' ? 'Поворот в нулевые координаты подтверждён Field_Node.'
      : operation === 'activate' ? 'Активация подтверждена Field_Node.'
        : `Выполнен и проверен один шаг ${delta}°. Для следующего шага нажмите кнопку ещё раз.`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось управлять тахеометром.'
  } finally {
    busy.value = false
    if (station_connected.value && selected_device.value?.enabled) {
      await refresh_face()
      await refresh_pending_status()
    }
  }
}

async function run_absolute_position(): Promise<void> {
  const device = selected_device.value
  if (!station_connected.value || !device?.enabled || busy.value || !capabilities.value.aiming || !valid_absolute_target.value) return
  busy.value = true
  message.value = ''
  error.value = ''
  try {
    const response = await position_station_telescope(station_connection.value, device.id,
      Number(target_hz.value), Number(target_v.value))
    if (response?.ok !== true || response.result?.verified !== true) {
      throw new Error('Field_Node не подтвердил достижение заданных углов.')
    }
    const angles = response.result.after_rad
    if (Array.isArray(angles) && angles.length >= 2 && angles.every(value => typeof value === 'number')) {
      last_angles.value = [Number(angles[0]), Number(angles[1])]
    }
    message.value = `Поворот на Hz ${Number(target_hz.value)}° / V ${Number(target_v.value)}° подтверждён.`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось повернуть тахеометр на заданные углы.'
  } finally {
    busy.value = false
    await refresh_pending_status()
  }
}

async function run_kolida(action: 'kolida_atr' | 'kolida_distance' | 'kolida_stop', label: string): Promise<void> {
  const device = selected_device.value
  const connection = station_connection.value
  if (!device?.enabled || !is_kolida_device(device) || !station_connected.value || busy.value) return
  const serial = String(device.options?.kolida_serial ?? '')
  if (!window.confirm(label + ' · ' + device.id + ' · № ' + serial + '?')) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const sequence = await read_kolida_sequence(connection, device.id, serial)
    if (connection !== station_connection.value || !station_connected.value || device !== selected_device.value) return
    const result = await execute_kolida_command(connection, device.id, sequence, { action })
    message.value = action === 'kolida_distance' ? 'Наклонное расстояние ' + result.slope_distance_m + ' м'
      : action === 'kolida_stop' ? 'Запрос принят. Остановка не подтверждена.' : 'ATR выполнено. Центрирование не проверено.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Станция не подтвердила команду.'
  } finally {
    busy.value = false
    await refresh_pending_status()
  }
}

async function recovery_action(action: 'cancel-all' | 'check-after-restart'): Promise<void> {
  const device = selected_device.value
  if (!device?.enabled || busy.value || !is_kolida_device(device)) return
  const prompt = action === 'cancel-all'
    ? 'Отменить локальную цель GEOSYNC? Это не очищает очередь прибора и не разблокирует движение.'
    : 'Выполнить проверку углов и Face после физического перезапуска? Проверка не разблокирует движение.'
  if (!window.confirm(prompt)) return
  busy.value = true
  message.value = ''
  error.value = ''
  try {
    const response = await kolida_recovery_action(station_connection.value, device.id, action)
    if (!response.result.ok) throw new Error('Проверка не завершена')
    message.value = response.result.message || 'Операция завершена.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Операция не завершена.'
  } finally {
    busy.value = false
    await refresh_pending_status()
  }
}

async function unlock_motion(): Promise<void> {
  const device = selected_device.value
  if (!station_connected.value || !device?.enabled || busy.value || !is_kolida_device(device)) return
  if (!window.confirm('Физически перезапустите тахеометр. Прибор неподвижен? Очередь команд не подтверждена программно.')) return
  if (!window.confirm('Снять блокировку движения у выбранного прибора? Старая цель будет удалена. Продолжайте только после физического перезапуска.')) return
  busy.value = true
  message.value = ''
  error.value = ''
  try {
    const response = await kolida_unlock_motion(station_connection.value, device.id)
    message.value = response.result.message || 'Операция завершена.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Блокировка не снята.'
  } finally {
    busy.value = false
    await refresh_pending_status()
  }
}

async function reset_pending_command(): Promise<void> {
  const device = selected_device.value
  if (!station_connected.value || !device?.enabled || busy.value) return
  if (!window.confirm('Остановить тахеометр, проверить его текущее положение и отменить последнюю незавершённую команду? Её цель не будет считаться достигнутой.')) return
  busy.value = true
  message.value = ''
  error.value = ''
  try {
    const response = await reset_station_telescope_pending(station_connection.value, device.id)
    if (response?.ok !== true) throw new Error('Field_Node не подтвердил сброс команды.')
    if (response.result?.reason === 'no_pending_command') {
      pending_command.value = false
      message.value = 'Незавершённой команды для сброса нет.'
    } else if (response.result?.reset !== true) {
      throw new Error(response.result?.message || 'Безопасный сброс не подтверждён.')
    } else {
      pending_command.value = false
      message.value = response.result.message || 'Команда сброшена после подтверждённой остановки.'
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось безопасно сбросить незавершённую команду.'
  } finally {
    busy.value = false
    await refresh_pending_status()
    if (!error.value) await refresh_face()
  }
}

async function set_auto_activation(enabled: boolean): Promise<void> {
  const device = selected_device.value
  if (!device || !capabilities.value.auto_activation || busy.value) return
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
  <button class="btn btn-primary" type="button" :disabled="disabled" @click="open_remote">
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
        <section class="face-control" aria-label="Управление кругом тахеометра">
          <div class="face-status">
            <strong>Текущий Face:</strong>
            <span v-if="face_loading" class="muted">Определение…</span>
            <span v-else-if="current_face" class="face-value">{{ current_face === 'face_i' ? 'Face I' : 'Face II' }}</span>
            <span v-else class="muted">Не определён</span>
            <button class="btn" type="button" :disabled="busy || face_loading || !selected_device?.enabled" @click="refresh_face">Обновить Face</button>
          </div>
          <div class="button-row">
            <button class="btn" type="button" :class="{ 'btn-primary': current_face === 'face_i' }" :disabled="busy || !selected_device?.enabled || current_face === 'face_i'" @click="change_face('face_i')">Переключить на Face I</button>
            <button class="btn" type="button" :class="{ 'btn-primary': current_face === 'face_ii' }" :disabled="busy || !selected_device?.enabled || current_face === 'face_ii'" @click="change_face('face_ii')">Переключить на Face II</button>
          </div>
        </section>
        <p v-if="selected_device" class="muted">Драйвер: {{ selected_driver?.name ?? selected_device.driver ?? 'неизвестен' }}</p>
        <label v-if="selected_device && capabilities.auto_activation" class="auto-activation-toggle">
          <input type="checkbox" :checked="auto_activation" :disabled="busy || !selected_device.enabled"
            @change="set_auto_activation(($event.target as HTMLInputElement).checked)" />
          Автоматическая активация GeoCOM
        </label>
        <p v-else-if="selected_device" class="muted">Драйвер не поддерживает настройку автоматической активации GeoCOM.</p>
        <label>
          Шаг одного нажатия, градусы
          <input v-model="step" type="number" min="0.001" max="5" step="0.001" inputmode="decimal" :disabled="busy" />
          <small>0,001–5°. Одно нажатие отправляет одну позиционную команду. Удержание не повторяет её.</small>
        </label>
        <section class="absolute-position-control" aria-label="Позиционирование по абсолютным углам">
          <strong>Поворот на заданные углы</strong>
          <div class="absolute-position-fields">
            <label>Hz, градусы<input v-model="target_hz" type="number" min="0" max="359.999999" step="0.000001" :disabled="busy" /></label>
            <label>V, градусы<input v-model="target_v" type="number" min="0" :max="selected_device && is_kolida_device(selected_device) ? 359.999999 : 179.999999" step="0.000001" :disabled="busy" /></label>
            <button class="btn btn-primary" type="button" :disabled="busy || !capabilities.aiming || !valid_absolute_target" @click="run_absolute_position">Повернуть</button>
          </div>
          <small>Прямое угловое позиционирование. Поиск отражателя, ATR и измерения не запускаются.</small>
        </section>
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
        <div v-if="selected_device && is_kolida_device(selected_device)" class="button-row">
          <button v-for="(label, action) in { kolida_atr: 'Наведение ATR', kolida_distance: 'Измерить расстояние', kolida_stop: 'Запрос остановки' }"
            :key="action" class="btn" type="button" :disabled="busy || !selected_device.enabled || pending_command"
            @click="run_kolida(action, label)">{{ label }}</button>
        </div>
        <div v-if="pending_command" class="pending-command-warning" role="status">
          <strong>Есть незавершённая команда.</strong> Новые движения могут быть заблокированы до проверки или сброса.
          <button v-if="selected_device && is_kolida_device(selected_device)" class="btn btn-danger" type="button" :disabled="busy || !selected_device?.enabled" @click="recovery_action('cancel-all')">Отменить все локальные команды</button>
          <button v-if="selected_device && is_kolida_device(selected_device)" class="btn" type="button" :disabled="busy || !selected_device?.enabled" @click="recovery_action('check-after-restart')">Проверить после перезапуска</button>
          <button v-if="selected_device && is_kolida_device(selected_device)" class="btn btn-danger" type="button" :disabled="busy || !selected_device?.enabled" @click="unlock_motion">Снять блокировку движения</button>
          <button class="btn btn-danger" type="button" :disabled="busy || !selected_device?.enabled" @click="reset_pending_command">Сбросить незавершённую команду</button>
        </div>
      </template>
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
  </div>
  </Teleport>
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
.absolute-position-control { display:grid; gap:8px; padding:12px; border:1px solid var(--border,#64748b55); border-radius:10px; }
.absolute-position-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) auto; gap:10px; align-items:end; }
.absolute-position-fields label { display:grid; gap:5px; }
@media(max-width:480px) { .absolute-position-fields { grid-template-columns:repeat(2,minmax(0,1fr)); } .absolute-position-fields button { grid-column:1/-1; } }
.tps-control-panel label { display: grid; gap: 6px; }
.tps-control-panel input, .tps-control-panel select { width: 100%; min-width: 0; }
.tps-control-panel small { color: var(--text-secondary); }
.face-control { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--border, #64748b55); border-radius: 10px; }
.face-status { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.face-value { font-weight: 700; }
.pending-command-warning { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--danger, #a83232); border-radius: 10px; }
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
