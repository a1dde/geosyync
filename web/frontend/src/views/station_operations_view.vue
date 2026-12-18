<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageHeader from '@/components/page_header.vue'
import StationResultPanel from '@/components/station_result_panel.vue'
import {
  learn_station_point, measure_station_point, read_station_cycles, read_station_devices,
  read_station_points, read_station_setups, run_station_cycle,
  type StationCycle, type StationDevice, type StationPoint, type StationSetup,
} from '@/api/station_client'
import { station_connected, station_connection } from '@/api/station_session'
import { publish_station_output } from '@/api/station_output'

type Mode = 'learn' | 'measure' | 'cycle'
const mode = ref<Mode>('learn')
const devices = ref<StationDevice[]>([])
const points = ref<StationPoint[]>([])
const setups = ref<StationSetup[]>([])
const cycles = ref<StationCycle[]>([])
const device_id = ref('')
const point_id = ref('')
const setup_id = ref('')
const cycle_id = ref('')
const face_mode = ref('per_point_two_face')
const use_atr = ref(true)
const point_name = ref('')
const numeric_id = ref('')
const create_if_missing = ref(false)
const busy = ref(false)
const loading = ref(false)
const error = ref('')
const result = ref<unknown>(null)
const result_title = ref('Результат операции')
const tps_devices = computed(() => devices.value.filter((item) => ['tps','leica','total_station'].includes(item.kind.toLowerCase())))
const enabled_cycles = computed(() => cycles.value.filter((item) => item.enabled))
const selected_point = computed(() => points.value.find((item) => item.id === point_id.value))
function face_status(face: 'face_i' | 'face_ii'): { scan: string; learned: boolean } {
  const scans = selected_point.value?.scan_faces as Record<string, { status?: string }> | undefined
  const learned = selected_point.value?.learned_faces as Record<string, { hz_rad?: number | null; v_rad?: number | null }> | undefined
  const face_learned = learned?.[face]
  return {
    scan: scans?.[face]?.status ?? 'never',
    learned: typeof face_learned?.hz_rad === 'number' && Number.isFinite(face_learned.hz_rad)
      && typeof face_learned?.v_rad === 'number' && Number.isFinite(face_learned.v_rad),
  }
}
const can_submit = computed(() => station_connected.value && !busy.value
  && (mode.value === 'cycle'
    ? !!cycle_id.value
    : !!device_id.value && !!point_id.value && !!setup_id.value))

async function load(): Promise<void> {
  if (!station_connected.value) return
  loading.value = true
  error.value = ''
  try {
    const [next_devices, next_points, next_setups, next_cycles] = await Promise.all([
      read_station_devices(station_connection.value), read_station_points(station_connection.value),
      read_station_setups(station_connection.value), read_station_cycles(station_connection.value),
    ])
    devices.value = next_devices
    points.value = next_points
    setups.value = next_setups
    cycles.value = next_cycles
    if (!tps_devices.value.some((item) => item.id === device_id.value)) device_id.value = tps_devices.value.find((item) => item.enabled)?.id ?? ''
    if (!points.value.some((item) => item.id === point_id.value)) point_id.value = points.value[0]?.id ?? ''
    if (!setups.value.some((item) => item.id === setup_id.value)) setup_id.value = setups.value[0]?.id ?? ''
    if (!cycles.value.some((item) => item.id === cycle_id.value)) cycle_id.value = enabled_cycles.value[0]?.id ?? ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось загрузить параметры операций.'
  } finally { loading.value = false }
}

async function submit(): Promise<void> {
  if (!can_submit.value) return
  busy.value = true
  error.value = ''
  result.value = null
  try {
    if (mode.value === 'learn') {
      result.value = await learn_station_point(station_connection.value, device_id.value, {
        point_id: point_id.value, setup_id: setup_id.value, face_mode: face_mode.value,
        use_atr: use_atr.value,
        ...(point_name.value.trim() ? { point_name: point_name.value.trim() } : {}),
        ...(numeric_id.value.trim() ? { numeric_id: Number(numeric_id.value) } : {}),
        create_if_missing: create_if_missing.value,
      })
      result_title.value = `Learn · ${point_id.value}`
    } else if (mode.value === 'measure') {
      result.value = await measure_station_point(station_connection.value, device_id.value, {
        point_ids: [point_id.value], setup_id: setup_id.value, face_mode: face_mode.value,
        use_atr: use_atr.value, allow_single_face: face_mode.value === 'face_i' || face_mode.value === 'face_ii',
      })
      result_title.value = `Single Measure · ${point_id.value}`
    } else {
      const response = await run_station_cycle(station_connection.value, cycle_id.value)
      result.value = response.result
      result_title.value = `Запуск цикла · ${cycle_id.value}`
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Операция завершилась ошибкой.'
    result.value = { ok: false, error: error.value }
    result_title.value = 'Ошибка операции'
  } finally {
    if (result.value !== null) publish_station_output(result_title.value, result.value)
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <section>
    <PageHeader title="Операции">
      <template #actions><button class="btn" :disabled="loading || !station_connected" @click="load">Обновить</button></template>
    </PageHeader>
    <p v-if="!station_connected" class="notice">Подключитесь к станции во вкладке «Узел».</p>
    <template v-else>
      <div class="button-row operation-modes" role="tablist" aria-label="Тип операции">
        <button class="btn" :class="{ 'btn-primary': mode === 'learn' }" role="tab" :aria-selected="mode === 'learn'" @click="mode = 'learn'; result = null">Learn</button>
        <button class="btn" :class="{ 'btn-primary': mode === 'measure' }" role="tab" :aria-selected="mode === 'measure'" @click="mode = 'measure'; result = null">Single Measure</button>
        <button class="btn" :class="{ 'btn-primary': mode === 'cycle' }" role="tab" :aria-selected="mode === 'cycle'" @click="mode = 'cycle'; result = null">Cycle start</button>
      </div>
      <details class="operation-config-collapse" open>
        <summary>Параметры операции</summary>
      <section class="panel form operation-form">
        <p v-if="loading" class="muted">Загрузка конфигурации…</p>
        <template v-else-if="mode === 'cycle'">
          <label><span class="field-label">Цикл</span>
            <select v-model="cycle_id"><option value="">Выберите цикл</option><option v-for="cycle in enabled_cycles" :key="cycle.id" :value="cycle.id">{{ cycle.name }} · {{ cycle.id }}</option></select>
          </label>
        </template>
        <template v-else>
          <div class="form-grid">
            <label class="wide"><span class="field-label">Тахеометр</span>
              <select v-model="device_id"><option value="">Выберите прибор</option><option v-for="device in tps_devices" :key="device.id" :value="device.id" :disabled="!device.enabled">{{ device.name }} · {{ device.id }}</option></select>
            </label>
            <label><span class="field-label">Пункт</span>
              <select v-model="point_id"><option value="">Выберите пункт</option><option v-for="point in points" :key="point.id" :value="point.id">{{ point.name || point.id }} · {{ point.id }}</option></select>
            </label>
            <label><span class="field-label">Стояние</span>
              <select v-model="setup_id"><option value="">Выберите стояние</option><option v-for="setup in setups" :key="setup.id" :value="setup.id">{{ setup.name || setup.id }}</option></select>
            </label>
            <label><span class="field-label">Положение круга</span>
              <select v-model="face_mode"><option value="per_point_two_face">Оба круга</option><option value="face_i">Круг I</option><option value="face_ii">Круг II</option></select>
            </label>
            <label class="check-field"><input v-model="use_atr" type="checkbox" /> Использовать ATR</label>
          </div>
          <div v-if="selected_point" class="face-state" aria-live="polite">
            <strong>Состояние наведения · {{ selected_point.name || selected_point.id }}</strong>
            <span>Face I: Scan — {{ face_status('face_i').scan }} · Learned — {{ face_status('face_i').learned ? 'есть' : 'нет' }}</span>
            <span>Face II: Scan — {{ face_status('face_ii').scan }} · Learned — {{ face_status('face_ii').learned ? 'есть' : 'нет' }}</span>
            <small>При ошибке последнего Scan используется Learned соответствующего круга. Если оба источника отсутствуют, измерение не начнётся.</small>
          </div>
          <div v-if="mode === 'learn'" class="form-grid learn-extra">
            <label><span class="field-label">Имя нового пункта (необязательно)</span><input v-model="point_name" /></label>
            <label><span class="field-label">Числовой ID (необязательно)</span><input v-model="numeric_id" type="number" min="1" /></label>
            <label class="check-field"><input v-model="create_if_missing" type="checkbox" /> Создать пункт, если его нет</label>
          </div>
        </template>
        <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
        <button class="btn btn-primary" :disabled="!can_submit || loading" @click="submit">
          {{ busy ? 'Выполняется…' : mode === 'learn' ? 'Выполнить Learn' : mode === 'measure' ? 'Измерить пункт' : 'Запустить цикл' }}
        </button>
      </section>
      </details>
      <StationResultPanel v-if="result !== null" :title="result_title" :result="result" />
    </template>
  </section>
</template>

<style scoped>
.operation-modes { margin-bottom:14px; }
.operation-config-collapse { margin-bottom:14px; }
.operation-config-collapse > summary { cursor:pointer; font-weight:700; padding:12px 15px; border:1px solid var(--border); border-radius:12px; background:var(--surface); }
.operation-config-collapse[open] > summary { border-radius:12px 12px 0 0; }
.operation-config-collapse[open] > .operation-form { border-radius:0 0 12px 12px; margin-top:0; }
.operation-form { display:grid; gap:14px; max-width:820px; }
.face-state { display:grid; gap:4px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; font-size:13px; }\n.face-state small { color:var(--muted); }\n.learn-extra { padding-top:12px; border-top:1px solid var(--border); }
.check-field { display:flex; align-items:center; gap:8px; align-self:end; min-height:40px; }
@media(max-width:600px) { .operation-modes { display:grid; grid-template-columns:1fr; } }
</style>
