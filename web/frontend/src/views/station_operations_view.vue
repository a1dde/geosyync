<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import PageHeader from '@/components/page_header.vue'
import StationResultPanel from '@/components/station_result_panel.vue'
import {
  get_kolida_cycle_error, has_kolida_aim, verify_kolida_device,
  is_kolida_device, learn_station_point, measure_station_point, read_station_cycles, read_station_devices,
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
const manual_aim_retry = ref(false)
const learn_failed_with_atr = ref(false)
const learn_atr_failed_face = ref<'face_i' | 'face_ii' | null>(null)
const learn_manual_completed_faces = ref<string[]>([])
const learn_manual_fallback_failed = ref(false)
const allow_partial = ref(false)
const point_name = ref('')
const numeric_id = ref('')
const create_if_missing = ref(false)
const busy = ref(false)
const loading = ref(false)
const error = ref('')
const result = ref<unknown>(null)
const partial_faces = computed(() => {
  const response = result.value
  if (!response || typeof response !== 'object') return []
  const data = 'result' in response ? response.result : response
  if (!data || typeof data !== 'object') return []
  const rows = 'measurements' in data && Array.isArray(data.measurements) ? data.measurements : [data]
  return rows.flatMap(row => {
    if (!row?.face_errors || typeof row.face_errors !== 'object') return []
    return Object.keys(row.face_errors).map(key =>
      `${row.point_id ?? ''} · нет измерения на круге ${key === 'face_i' ? 'I' : 'II'}`)
  })
})
const learn_atr_requested = computed(() => {
  if (!result.value || typeof result.value !== 'object') return false
  const response = result.value as Record<string, any>
  const data = response.result && typeof response.result === 'object' ? response.result : response
  return data.atr_requested === true
})
const learn_atr_face_status = computed(() => {
  if (mode.value !== 'learn' || !is_kolida_point.value || !result.value || typeof result.value !== 'object') return []
  const response = result.value as Record<string, any>
  const data = response.result && typeof response.result === 'object' ? response.result : response
  if (data.atr_requested !== true) return []

  // Raw GeoCOM exchange records preserve AUT_FineAdjust's return code. Pair
  // each FineAdjust with the most recently confirmed instrument face (RPC 2026).
  // Use the last FineAdjust result per face so a successful retry supersedes
  // an earlier no-target response.
  const latest_by_face: Record<string, number> = {}
  let current_face: string | null = null
  if (Array.isArray(data.geocom_raw)) {
    for (const exchange of data.geocom_raw) {
      if (!exchange || typeof exchange !== 'object') continue
      if (exchange.rpc_id === 2026) {
        const side = Array.isArray(exchange.response_fields) ? String(exchange.response_fields[0] ?? '') : ''
        if (side === '0') current_face = 'face_i'
        else if (side === '1') current_face = 'face_ii'
      } else if (exchange.rpc_id === 9037 && current_face) {
        const code = Number(exchange.rpc_return_code)
        if (Number.isFinite(code)) latest_by_face[current_face] = code
      }
    }
  }

  const labels: Record<string, string> = { face_i: 'Face I', face_ii: 'Face II' }
  const statuses = ['face_i', 'face_ii'].flatMap(face => {
    const code = latest_by_face[face]
    if (code === undefined) return []
    return [{ face, label: labels[face], code, ok: code === 0 }]
  })
  if (statuses.length) return statuses

  const checked = Array.isArray(data.atr_checked_faces) ? data.atr_checked_faces as string[] : []
  return ['face_i', 'face_ii'].filter(face => checked.includes(face)).map(face => ({
    face, label: labels[face], code: 0, ok: true,
  }))
})
const result_title = ref('Результат операции')
const tps_devices = computed(() => devices.value.filter((item) => ['tps','leica','total_station'].includes(item.kind.toLowerCase())))
const kolida_devices = computed(() => tps_devices.value.filter(is_kolida_device))
const runnable_cycles = computed(() => cycles.value.filter(item =>
  item.cycle_type === 'sensors' || tps_devices.value.some(device => device.enabled && device.id === item.device_id)))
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
const selected_cycle = computed(() => runnable_cycles.value.find(item => item.id === cycle_id.value))
const is_kolida_point = computed(() => kolida_devices.value.some(item => item.id === device_id.value))
const kolida_target = computed(() => {
  const cycle = selected_cycle.value
  const target_id = mode.value === 'cycle'
    ? (cycle?.cycle_type === 'leica' ? cycle.device_id : undefined) : device_id.value
  return kolida_devices.value.find(item => item.id === target_id)
})
const is_confirming = ref(false)
let is_mounted = true
onBeforeUnmount(() => { is_mounted = false })
watch([device_id, is_kolida_point], () => {
  if (is_kolida_point.value) {
    face_mode.value = 'per_point_two_face'
    allow_partial.value = false
    setup_id.value = String(kolida_target.value?.options?.setup_id || device_id.value)
    use_atr.value = true
  } else {
    face_mode.value = 'per_point_two_face'
    use_atr.value = true
    setup_id.value = setups.value.find(item => item.id === device_id.value)?.id ?? setups.value[0]?.id ?? ''
  }
})
watch([mode, device_id, point_id, setup_id, cycle_id, face_mode, allow_partial, point_name,
  numeric_id, create_if_missing, station_connection, loading], () => { is_confirming.value = false; manual_aim_retry.value = false; learn_failed_with_atr.value = false; learn_atr_failed_face.value = null; learn_manual_completed_faces.value = []; learn_manual_fallback_failed.value = false })
watch(use_atr, (enabled) => { if (enabled) manual_aim_retry.value = false })
const kolida_issue = computed(() => {
  const device = kolida_target.value
  if (!device) return ''
  const serial = device.options?.kolida_serial
  if (typeof serial !== 'string' || !/^[0-9]+$/.test(serial)) return 'Укажите серийный номер KTS-591.'
  if (mode.value === 'cycle' && selected_cycle.value) {
    return get_kolida_cycle_error(device, selected_cycle.value, points.value, setups.value)
  }
  if (!selected_point.value) return 'Выберите пункт или создайте его в разделе «Пункты».'
  const setup = setups.value.find(item => item.id === setup_id.value)
  if (!setup) return 'Для KTS-591 требуется стояние ' + device.id + '.'
  if (mode.value === 'measure') {
    if (!has_kolida_aim(selected_point.value, face_mode.value)) return 'Сначала выполните Learn для выбранного пункта.'
  }
  return ''
})
const can_submit = computed(() => station_connected.value && !busy.value && !loading.value && !kolida_issue.value
  && (mode.value === 'cycle'
    ? runnable_cycles.value.some(item => item.id === cycle_id.value)
    : tps_devices.value.some(item => item.enabled && item.id === device_id.value) && !!point_id.value && !!setup_id.value))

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
    if (is_kolida_point.value) setup_id.value = String(kolida_target.value?.options?.setup_id || device_id.value)
    else if (!setups.value.some((item) => item.id === setup_id.value)) setup_id.value = setups.value[0]?.id ?? ''
    if (!runnable_cycles.value.some((item) => item.id === cycle_id.value)) cycle_id.value = runnable_cycles.value[0]?.id ?? ''
  } catch (cause) {
    devices.value = []
    cycles.value = []
    mode.value = 'learn'
    error.value = cause instanceof Error ? cause.message : 'Не удалось загрузить параметры операций.'
  } finally { loading.value = false }
}

function face_from_atr_error(message: string): 'face_i' | 'face_ii' | null {
  const normalized = message.toLowerCase().replaceAll('-', '_')
  if (normalized.includes('face_ii') || normalized.includes('face ii')) return 'face_ii'
  if (normalized.includes('face_i') || normalized.includes('face i')) return 'face_i'
  return null
}

function face_label(face: 'face_i' | 'face_ii'): string {
  return face === 'face_i' ? 'Face I' : 'Face II'
}

async function confirm_manual_learn_face(face: 'face_i' | 'face_ii'): Promise<void> {
  if (busy.value || loading.value || !is_kolida_point.value || mode.value !== 'learn') return
  const label = face_label(face)
  if (!window.confirm(
    `Переведите тахеометр на ${label}, вручную наведитесь точно на центр отражателя и дождитесь полной остановки. ` +
    `После этого подтвердите ручной Learn без ATR для ${label}. Field_Node проверит, что прибор действительно находится на выбранном круге.`,
  )) return

  const connection = station_connection.value
  busy.value = true
  error.value = ''
  result.value = null
  learn_manual_fallback_failed.value = false
  try {
    await verify_kolida_device(connection, device_id.value, String(kolida_target.value?.options?.kolida_serial ?? ''))
    const common = {
      point_id: point_id.value,
      setup_id: setup_id.value,
      point_name: point_name.value.trim() || undefined,
      numeric_id: numeric_id.value.trim() ? Number(numeric_id.value) : undefined,
      create_if_missing: create_if_missing.value,
    }
    const manual_result = await learn_station_point(connection, device_id.value, {
      ...common,
      face_mode: face,
      use_atr: false,
      operator_confirmed_manual_aim: true,
    })
    learn_manual_completed_faces.value = [...new Set([...learn_manual_completed_faces.value, face])]
    result.value = manual_result
    result_title.value = `Learn · ${point_id.value} · ${label} без ATR`
    learn_failed_with_atr.value = false
    learn_atr_failed_face.value = null
    learn_manual_fallback_failed.value = false

    if (face_mode.value === 'per_point_two_face') {
      const other: 'face_i' | 'face_ii' = face === 'face_i' ? 'face_ii' : 'face_i'
      if (!learn_manual_completed_faces.value.includes(other)) {
        try {
          const other_result = await learn_station_point(connection, device_id.value, {
            ...common,
            face_mode: other,
            use_atr: true,
          })
          learn_manual_completed_faces.value = [...new Set([...learn_manual_completed_faces.value, other])]
          result.value = { ok: true, learn_results: [manual_result, other_result], message: `Learn завершён для ${label} вручную и ${face_label(other)} через ATR.` }
          result_title.value = `Learn · ${point_id.value} · оба круга`
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : 'ATR не смог выполнить Learn на втором круге.'
          error.value = message
          learn_atr_failed_face.value = face_from_atr_error(message) ?? other
          learn_failed_with_atr.value = true
          result.value = { ok: false, error: message, completed_faces: learn_manual_completed_faces.value }
          result_title.value = 'ATR не захватил цель на втором круге'
        }
      }
    }
    try { points.value = await read_station_points(connection) }
    catch { error.value = error.value || 'Learn сохранён, но список пунктов не удалось обновить.' }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Ручной Learn без ATR не выполнен.'
    result.value = { ok: false, error: error.value }
    learn_atr_failed_face.value = face
    learn_failed_with_atr.value = true
    learn_manual_fallback_failed.value = true
  } finally {
    is_confirming.value = false
    if (result.value !== null) publish_station_output(result_title.value, result.value)
    busy.value = false
  }
}

async function submit(): Promise<void> {
  if (!can_submit.value) return
  const target = kolida_target.value
  if (target && !is_confirming.value) {
    is_confirming.value = true
    return
  }
  const connection = station_connection.value
  busy.value = true
  error.value = ''
  result.value = null
  if (mode.value === 'learn') { learn_manual_completed_faces.value = []; learn_atr_failed_face.value = null; learn_manual_fallback_failed.value = false }
  try {
    if (target) {
      await verify_kolida_device(connection, target.id, String(target.options?.kolida_serial))
      if (mode.value === 'cycle') {
        const current = (await read_station_cycles(connection)).find(item => item.id === cycle_id.value)
        if (!current || JSON.stringify(current) !== JSON.stringify(selected_cycle.value)) {
          throw new Error('Цикл изменился. Обновите список и проверьте параметры.')
        }
      }
      if (!is_mounted || !is_confirming.value || connection !== station_connection.value || !station_connected.value) return
    }
    if (mode.value === 'learn') {
      result.value = await learn_station_point(station_connection.value, device_id.value, {
        point_id: point_id.value, setup_id: setup_id.value, face_mode: face_mode.value,
        use_atr: use_atr.value,
        operator_confirmed_manual_aim: manual_aim_retry.value,
        ...(point_name.value.trim() ? { point_name: point_name.value.trim() } : {}),
        ...(numeric_id.value.trim() ? { numeric_id: Number(numeric_id.value) } : {}),
        create_if_missing: create_if_missing.value,
      })
      result_title.value = `Learn · ${point_id.value}`
      learn_failed_with_atr.value = false
      manual_aim_retry.value = false
      if (target) {
        try { points.value = await read_station_points(connection) }
        catch { points.value = []; error.value = 'Обновите список пунктов после Learn.' }
      }
    } else if (mode.value === 'measure') {
      result.value = await measure_station_point(station_connection.value, device_id.value, {
        point_ids: [point_id.value], setup_id: setup_id.value, face_mode: face_mode.value,
        use_atr: use_atr.value, allow_single_face: face_mode.value !== 'per_point_two_face' || (is_kolida_point.value && allow_partial.value),
      })
      result_title.value = `Single Measure · ${point_id.value}`
    } else {
      const response = await run_station_cycle(station_connection.value, cycle_id.value)
      result.value = response.result
      result_title.value = `Запуск цикла · ${cycle_id.value}`
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Операция завершилась ошибкой.'
    learn_failed_with_atr.value = mode.value === 'learn' && is_kolida_point.value && use_atr.value
    learn_atr_failed_face.value = learn_failed_with_atr.value ? face_from_atr_error(error.value) : null
    result.value = { ok: false, error: error.value }
    result_title.value = 'Ошибка операции'
  } finally {
    is_confirming.value = false
    if (result.value !== null) publish_station_output(result_title.value, result.value)
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <section>
    <PageHeader title="Операции">
      <template #actions><button class="btn" :disabled="busy || loading || !station_connected" @click="load">Обновить</button></template>
    </PageHeader>
    <p v-if="!station_connected" class="notice">Подключитесь к станции во вкладке «Узел».</p>
    <template v-else>
      <div class="button-row operation-modes" role="tablist" aria-label="Тип операции">
        <button class="btn" :disabled="busy || loading" :class="{ 'btn-primary': mode === 'learn' }" role="tab" :aria-selected="mode === 'learn'" @click="mode = 'learn'; result = null">Learn</button>
        <button class="btn" :disabled="busy || loading" :class="{ 'btn-primary': mode === 'measure' }" role="tab" :aria-selected="mode === 'measure'" @click="mode = 'measure'; result = null">Single Measure</button>
        <button class="btn" :disabled="busy || loading" :class="{ 'btn-primary': mode === 'cycle' }" role="tab" :aria-selected="mode === 'cycle'" @click="mode = 'cycle'; result = null">Cycle start</button>
      </div>
      <details class="operation-config-collapse" open>
        <summary>Параметры операции</summary>
      <fieldset class="panel form operation-form" :disabled="busy">
        <p v-if="loading" class="muted">Загрузка конфигурации…</p>
        <template v-else-if="mode === 'cycle'">
          <label><span class="field-label">Цикл</span>
            <select v-model="cycle_id"><option value="">Выберите цикл</option><option v-for="cycle in runnable_cycles" :key="cycle.id" :value="cycle.id">{{ cycle.name }} · {{ cycle.id }} · {{ cycle.enabled ? 'включён' : 'отключён · ручной запуск' }}</option></select>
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
            <label v-if="is_kolida_point && mode === 'measure' && face_mode === 'per_point_two_face'" class="check-field">
              <input v-model="allow_partial" type="checkbox" /> Сохранить результат одного круга при отказе второго
            </label>
          </div>
          <div v-if="selected_point" class="face-state" aria-live="polite">
            <strong>Состояние наведения · {{ selected_point.name || selected_point.id }}</strong>
            <span>Face I: Scan — {{ face_status('face_i').scan }} · Learned — {{ face_status('face_i').learned ? 'есть' : 'нет' }}</span>
            <span>Face II: Scan — {{ face_status('face_ii').scan }} · Learned — {{ face_status('face_ii').learned ? 'есть' : 'нет' }}</span>
            <small v-if="is_kolida_point">Для измерения нужен Learn. При ошибке Scan станция использует обученное направление.</small>
            <small v-else>При ошибке последнего Scan используется Learned соответствующего круга. Если оба источника отсутствуют, измерение не начнётся.</small>
          </div>
          <div v-if="mode === 'learn'" class="form-grid learn-extra">
            <label><span class="field-label">Имя нового пункта (необязательно)</span><input v-model="point_name" /></label>
            <label><span class="field-label">Числовой ID (необязательно)</span><input v-model="numeric_id" type="number" min="1" /></label>
            <label class="check-field"><input v-model="create_if_missing" type="checkbox" /> Создать пункт, если его нет</label>
          </div>
        </template>
        <template v-if="kolida_target">
          <p class="notice">KTS-591 · {{ kolida_target.id }} · № {{ kolida_target.options?.kolida_serial }} ·
            ATR {{ (mode === 'cycle' ? true : use_atr) ? 'вкл.' : 'выкл.' }}
            <span v-if="mode === 'cycle'"> · Пункты {{ selected_cycle?.point_ids?.join(', ') }}</span>
            <br />
            <span v-if="use_atr || mode === 'cycle'">Центрирование на призме не подтверждается прибором. </span>
            <span v-if="mode === 'learn'">Learn измеряет по текущему направлению трубы.</span>
          </p>
          <p v-if="kolida_issue" class="notice notice-error">{{ kolida_issue }}</p>
          <div v-if="learn_failed_with_atr && mode === 'learn' && is_kolida_point && !busy" class="notice notice-error">
            <strong v-if="!learn_manual_fallback_failed">ATR не обнаружил цель на {{ learn_atr_failed_face ? face_label(learn_atr_failed_face) : 'одном из кругов' }}.</strong>
            <strong v-else>Ручной Learn для {{ learn_atr_failed_face ? face_label(learn_atr_failed_face) : 'выбранного круга' }} не завершился.</strong>
            <p v-if="!learn_manual_fallback_failed">Не сохраняем это наведение как Learn автоматически. Переведите прибор на указанный круг, вручную наведитесь точно на центр отражателя и подтвердите Learn без ATR. Field_Node проверит фактический Face и не будет переключать круг после подтверждения.</p>
            <p v-else>Проверьте, что тахеометр действительно находится на этом круге и вручную наведён на центр отражателя, затем повторите подтверждение.</p>
            <button v-if="learn_atr_failed_face" class="btn" :disabled="busy || loading" @click="confirm_manual_learn_face(learn_atr_failed_face)">{{ learn_manual_fallback_failed ? 'Повторить' : 'Подтвердить' }} ручной Learn · {{ face_label(learn_atr_failed_face) }} без ATR</button>
            <p v-else class="muted">Не удалось определить Face из ответа станции. Проверьте журнал и повторите Learn отдельно для нужного круга.</p>
          </div>
          <div v-if="is_confirming && !busy" class="notice">
            <p>Проверьте прибор и свободное пространство для поворота. Цель · {{ mode === 'cycle' ? cycle_id : point_id }}</p>
            <p v-if="mode === 'learn' && manual_aim_retry"><strong>Подтверждение оператора:</strong> ATR отключён; измерение будет выполнено по текущему ручному наведению.</p>
            <div class="button-row">
              <button class="btn" @click="is_confirming = false">Отмена</button>
              <button class="btn btn-primary" :disabled="!can_submit" @click="submit">Подтвердить {{ mode }}</button>
            </div>
          </div>
        </template>
        <div v-if="mode === 'learn' && is_kolida_point && learn_atr_requested" class="notice" aria-live="polite">
          <strong>Результат ATR по кругам</strong>
          <template v-if="learn_atr_face_status.length">
            <p v-for="face in learn_atr_face_status" :key="face.face">
              {{ face.label }}:
              <strong v-if="face.ok">ATR сработал — FineAdjust завершился успешно.</strong>
              <strong v-else class="atr-failed">ATR не сработал — код GeoCOM {{ face.code }}.</strong>
            </p>
          </template>
          <p v-else>В результате операции нет сохранённых данных, чтобы определить исход ATR отдельно для каждого круга.</p>
          <small>Успешное сохранение углов Learn через EDM fallback не означает, что ATR захватил отражатель.</small>
        </div>
        <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
        <button v-if="!is_confirming || busy" class="btn btn-primary" :disabled="!can_submit || loading" @click="submit">
          {{ busy ? 'Выполняется…' : mode === 'learn' ? 'Выполнить Learn' : mode === 'measure' ? 'Измерить пункт' : 'Запустить цикл' }}
        </button>
      </fieldset>
      </details>
      <p v-if="partial_faces.length" class="notice notice-error" role="alert">
        Сохранён результат одного круга. {{ partial_faces.join(' · ') }}
      </p>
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
.operation-form { min-width:0; display:grid; gap:14px; max-width:820px; }
.face-state { display:grid; gap:4px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; font-size:13px; }
.face-state small { color:var(--muted); }
.atr-failed { color:var(--danger-text, #b42318); }
.learn-extra { padding-top:12px; border-top:1px solid var(--border); }
.check-field { display:flex; align-items:center; gap:8px; align-self:end; min-height:40px; }
@media(max-width:600px) { .operation-modes { display:grid; grid-template-columns:1fr; } }
</style>
