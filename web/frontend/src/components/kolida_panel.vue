<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  execute_kolida_command, read_kolida_sequence, reset_kolida_pending, type KolidaCommand, type StationDevice,
} from '@/api/station_client'
import { station_connection, station_connected } from '@/api/station_session'
import { publish_station_output } from '@/api/station_output'
import StationResultPanel from '@/components/station_result_panel.vue'

type PanelCommand = KolidaCommand | { action: 'reset_pending' }
const props = defineProps<{ devices: StationDevice[] }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const directions = { left: 'Влево', right: 'Вправо', up: 'Вверх', down: 'Вниз' } as const
const device_id = ref('')
const device = computed(() => props.devices.find(item => item.id === device_id.value && item.enabled))
const serial = computed(() => device.value?.options?.kolida_serial)
const has_serial = computed(() => typeof serial.value === 'string' && /^[0-9]+$/.test(serial.value))
const step = ref<number | string>(0.05)
const is_valid_step = computed(() => typeof step.value === 'number' && step.value > 0 && step.value < 360)
const pending = ref<{ command: PanelCommand; title: string } | null>(null)
const is_busy = ref(false)
const error = ref('')
const result = ref<Record<string, unknown> | null>(null)
const title = ref('')
let is_mounted = true
onBeforeUnmount(() => { is_mounted = false })
watch([device_id, serial, station_connection], () => {
  pending.value = null
  result.value = null
  error.value = ''
})

function prepare(command: PanelCommand, label: string): void {
  if (!device.value || !has_serial.value || is_busy.value || pending.value) return
  pending.value = { command, title: label + ' · ' + device_id.value + ' · № ' + serial.value }
  result.value = null
  error.value = ''
}

async function confirm_command(): Promise<void> {
  if (!pending.value || !device.value || typeof serial.value !== 'string' || is_busy.value || !station_connected.value) return
  const request = pending.value
  const connection = station_connection.value
  const target = device_id.value
  is_busy.value = true
  emit('busy', true)
  let has_sent = false
  try {
    const sequence = await read_kolida_sequence(connection, target, serial.value,
      request.command.action === 'reset_pending' ? 'reset_pending' : 'manual')
    if (!is_mounted || connection !== station_connection.value || !station_connected.value
      || pending.value !== request || target !== device_id.value) return
    has_sent = true
    const response = request.command.action === 'reset_pending'
      ? await reset_kolida_pending(connection, target)
      : await execute_kolida_command(connection, target, sequence, request.command)
    if (connection !== station_connection.value) return
    title.value = request.command.action === 'reset_pending'
      ? 'Прибор остановлен. Незавершённая команда сброшена. Предыдущая цель не считается достигнутой.'
      : request.title
    if (request.command.action === 'kolida_stop') title.value += ' · Остановка не подтверждена'
    if (request.command.action === 'kolida_atr') title.value += ' · Центрирование не проверено'
    if (request.command.action === 'kolida_distance') title.value += ' · ' + response.slope_distance_m + ' м'
    result.value = response
    publish_station_output(title.value, response)
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : 'Ошибка связи со станцией.'
    error.value = has_sent ? 'Результат не подтверждён. Проверьте прибор и журнал до следующей команды. ' + detail : detail
  } finally {
    pending.value = null
    is_busy.value = false
    emit('busy', false)
  }
}
</script>

<template>
  <section class="panel form kolida">
    <label><span class="field-label">Kolida KTS-591 · ручное управление</span>
      <select v-model="device_id" :disabled="!!pending">
        <option value="">Выберите прибор</option>
        <option v-for="item in devices" :key="item.id" :value="item.id" :disabled="!item.enabled">
          {{ item.name }} · {{ item.id }} {{ item.enabled ? '' : '· выключен' }}
        </option>
      </select>
    </label>
    <p class="muted">Режим призмы. Для работы по пунктам выберите Learn, Single Measure или Cycle start.</p>
    <p v-if="device && !has_serial" class="notice">Укажите серийный номер в настройках тахеометра.</p>
    <template v-else-if="device">
      <div v-if="pending" class="notice" role="alert">
        <strong>{{ pending.title }}</strong>
        <p v-if="is_busy">Выполняется… Дождитесь ответа станции.</p>
        <template v-else>
          <p v-if="pending.command.action === 'reset_pending'">Сверьте номер прибора. Станция остановит привод и проверит устойчивость прибора. После проверки она отменит предыдущую команду без повторного наведения.</p>
          <p v-else>Сверьте номер прибора. Убедитесь, что прибор неподвижен и ничто не мешает повороту.</p>
          <div class="button-row">
            <button class="btn" @click="pending = null">Отмена</button>
            <button class="btn btn-primary" @click="confirm_command">Подтвердить команду</button>
          </div>
        </template>
      </div>
      <template v-else>
        <label><span class="field-label">Шаг поворота в градусах</span>
          <input v-model.number="step" type="number" min="0" step="any" />
        </label>
        <p v-if="!is_valid_step" class="notice">Введите шаг больше 0 и меньше 360°.</p>
        <div class="button-row">
          <button v-for="(label, direction) in directions" :key="direction" class="btn" :disabled="!is_valid_step"
            @click="prepare({ action: 'kolida_step', direction, step_deg: Number(step) }, label + ' на ' + step + '°')">{{ label }}</button>
        </div>
        <div class="button-row">
          <button class="btn" @click="prepare({ action: 'kolida_atr' }, 'Наведение ATR')">Наведение ATR</button>
          <button class="btn" @click="prepare({ action: 'kolida_distance' }, 'Наклонное расстояние')">Измерить расстояние</button>
          <button class="btn" @click="prepare({ action: 'kolida_park' }, 'Парковка трубы вниз')">Парковка вниз</button>
          <button class="btn" @click="prepare({ action: 'kolida_stop' }, 'Запрос остановки')">Запрос остановки</button>
          <button class="btn" @click="prepare({ action: 'reset_pending' }, 'Сбросить незавершённую команду')">Сбросить незавершённую команду</button>
        </div>
      </template>
      <p class="notice">Запрос остановки доступен только в простое. Он не прерывает текущую операцию и не подтверждает остановку привода.</p>
    </template>
    <p v-if="error" role="alert" class="notice notice-error">{{ error }}</p>
    <StationResultPanel v-if="result" :title="title" :result="result" />
  </section>
</template>

<style scoped>
.kolida { display: grid; gap: 14px; max-width: 820px; }
.button-row { flex-wrap: wrap; }
</style>
