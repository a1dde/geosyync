<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import type {
  AlignmentRequest,
  AlignmentResponse,
  CycleSequence,
  Group,
  MeasurementCycle,
  MeasurementCycleDetail,
  MeasurementRunResponse,
  Point,
  TpsStation,
} from '@/api/types'
import DataTable, { type Column } from '@/components/data_table.vue'
import CycleProgress from '@/components/cycle_progress.vue'
import PageHeader from '@/components/page_header.vue'
import ScheduleDateInput from '@/components/schedule_date_input.vue'
import StatusPill from '@/components/status_pill.vue'
import { use_resource } from '@/composables/use_resource'
import { format_channel_label, format_cycle_date, format_method_label } from '@/domain/operator_text'

const modes = [
  { id: 'run', label: 'Обход' },
  { id: 'history', label: 'История' },
  { id: 'alignment', label: 'Створность' },
] as const
const mode = ref<(typeof modes)[number]['id']>('run')
const is_cycle_active = ref(false)

const props = defineProps<{ record_id?: number | null }>()
const schedule_id = ref<number | ''>(props.record_id ?? '')
const schedule_search = ref('')
const schedules = use_resource(() => api.cycle_sequences({ limit: 1000, order_by: 'name' }), [] as CycleSequence[])
const schedule_options = computed(() => schedules.data.value.filter((item) =>
  item.id === schedule_id.value || item.name.toLocaleLowerCase().includes(schedule_search.value.trim().toLocaleLowerCase()),
))
watch(() => props.record_id, (record_id) => { schedule_id.value = record_id ?? '' })
const sequence = ref<{ data: CycleSequence; groups: Group[]; method: string; station: string | null; setup_id: number | null } | null>(null)
const is_sequence_loading = ref(false)
const sequence_error = ref('')

watch(schedule_id, async (record_id, _, on_cleanup) => {
  sequence.value = null
  sequence_error.value = ''
  is_sequence_loading.value = record_id !== ''
  if (record_id === '') return
  let cancelled = false
  on_cleanup(() => { cancelled = true })
  try {
    const [data, groups, methods, schedules] = await Promise.all([
      api.cycle_sequence(record_id), api.cycle_sequence_groups(record_id), api.methods({ limit: 100 }), api.scheduler(),
    ])
    const binding = schedules.find((item) => item.sequence_id === record_id)
    if (!cancelled) sequence.value = {
      data, groups, method: format_method_label(methods.find((method) => method.id === data.method)?.name),
      station: binding?.station_label ?? null, setup_id: binding?.setup_id ?? null,
    }
  } catch (cause) {
    if (!cancelled) sequence_error.value = cause instanceof ApiError ? cause.message : 'Не удалось загрузить расписание.'
  } finally {
    if (!cancelled) is_sequence_loading.value = false
  }
}, { immediate: true })

const result_columns: Column[] = [
  { key: 'point_name', label: 'Пункт', card: 'title' },
  { key: 'hz_dir', label: 'Hz, рад', numeric: true, precision: 6 },
  { key: 'v_dir', label: 'V, рад', numeric: true, precision: 6 },
  { key: 's_dist', label: 'SD, м', numeric: true, precision: 4 },
  { key: 'n_disp_mm', label: 'ΔN, мм', numeric: true, precision: 1, signed: true },
  { key: 'e_disp_mm', label: 'ΔE, мм', numeric: true, precision: 1, signed: true },
  { key: 'h_disp_mm', label: 'ΔH, мм', numeric: true, precision: 1, signed: true },
]
const sensor_columns: Column[] = [
  { key: 'sensor', label: 'Датчик', card: 'title' },
  { key: 'channel', label: 'Канал' },
  { key: 'value', label: 'Значение' },
]

const stations = use_resource(() => api.tps_stations(), [] as TpsStation[])
const alignment_points = use_resource(() => api.points({ limit: 500, order_by: 'name' }), [] as Point[])
const cycles = use_resource(
  api.tps_cycle_history,
  [] as MeasurementCycle[],
)
const application = use_resource(() => api.application_status(), null as Awaited<
  ReturnType<typeof api.application_status>
> | null)

const is_running = ref(false)
const run_error = ref('')
const outcome = ref<MeasurementRunResponse | null>(null)
const cycle = ref<MeasurementCycleDetail | null>(null)
const history_cycle_id = ref<number | ''>('')
const history_number = ref('')
const history_day = ref('')
const history_filter_error = ref('')
const history_filters = ref<{ cycle_id?: number; day?: string }>({})
const history_page = ref(0)
const history_page_size = 20
const history = use_resource(() => api.tps_cycle_history({
  skip: history_page.value * history_page_size, limit: history_page_size + 1,
  ...history_filters.value,
}), [] as MeasurementCycle[])
const history_rows = computed(() => history.data.value.slice(0, history_page_size))
const alignment_cycles = computed(() => {
  const current = cycle.value
  return current && !cycles.data.value.some((entry) => entry.id === current.cycle_id)
    ? [{ id: current.cycle_id, date: current.date }, ...cycles.data.value] : cycles.data.value
})

function open_history_page(page: number): void {
  history_page.value = page
  void history.reload()
}

function search_history(): void {
  history_filter_error.value = ''
  let day: string | undefined
  if (/\d/.test(history_day.value)) {
    const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(history_day.value)
    const iso = match ? `${match[3]}-${match[2]}-${match[1]}` : ''
    const date = new Date(iso)
    if (!iso || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
      history_filter_error.value = 'Введите дату в формате ДД.ММ.ГГГГ.'
      return
    }
    day = iso
  }
  history_filters.value = { cycle_id: history_number.value ? Number(history_number.value) : undefined, day }
  open_history_page(0)
}

watch(mode, (value) => {
  if (value === 'history' && !history.has_loaded.value) open_history_page(0)
})

const is_history_loading = ref(false)
const history_error = ref('')
const sensor_readings = ref<{ id: number; sensor: string; channel: string; value: number | string }[]>([])
const sensor_readings_error = ref('')
const is_loading_sensor_readings = ref(false)

/** What still blocks the run, said next to the button instead of a silent grey. */
const run_blocker = computed(() => {
  if (schedules.error.value) return schedules.error.value
  if (schedule_id.value === '') return 'Выберите расписание'
  if (is_sequence_loading.value) return 'Загружаем расписание…'
  if (!sequence.value) return sequence_error.value || 'Расписание недоступно.'
  if (!sequence.value.station) return sequence.value.setup_id
    ? 'Назначенная станция недоступна.' : 'Назначьте станцию в расписании.'
  if (!sequence.value.groups.length) return 'Добавьте группы в расписание.'
  return ''
})

const is_progress_unavailable = ref(false)

async function retry_application(): Promise<void> {
  await application.reload()
  is_cycle_active.value = false
  is_progress_unavailable.value = false
}

const busy = computed(() => is_cycle_active.value || application.data.value?.detail.state === 'busy')
function update_cycle_active(active: boolean): void {
  if (is_cycle_active.value && !active && !is_running.value) void application.reload()
  is_cycle_active.value = active
}
const can_run = computed(() => !is_running.value && !busy.value && !is_history_loading.value && !application.error.value
  && application.data.value?.reachable === true && run_blocker.value === '')

function open_outcome(): void {
  const record_id = outcome.value?.cycle_id
  if (record_id == null) return
  mode.value = 'history'
  if (history_cycle_id.value !== record_id || !cycle.value) void show_cycle(record_id)
}

function _format_cycle_label(item: MeasurementCycle): string {
  return `${format_cycle_date(item.date)} · Цикл № ${item.id}`
}

/** Displacements are stored in metres and shown in millimetres. */
const cycle_station_label = computed(() => {
  const setup = cycle.value?.setup
  if (!setup) return ''
  return stations.data.value.find((item) => item.id === setup.id)?.setup_pnt.name ?? `Пункт № ${setup.pts_id}`
})

const result_rows = computed(() =>
  (cycle.value?.measurements ?? []).map((measured) => ({
    ...measured,
    n_disp_mm: measured.displacement ? measured.displacement.n_disp * 1000 : null,
    e_disp_mm: measured.displacement ? measured.displacement.e_disp * 1000 : null,
    h_disp_mm: measured.displacement ? measured.displacement.H_disp * 1000 : null,
  })),
)

async function show_cycle(record_id: number | ''): Promise<void> {
  history_cycle_id.value = record_id
  history_error.value = ''
  cycle.value = null
  sensor_readings.value = []
  sensor_readings_error.value = ''
  if (record_id === '') return
  is_history_loading.value = true
  try {
    cycle.value = await api.measurement_cycle(record_id)
    await load_sensor_readings(record_id)
  } catch (cause) {
    history_error.value = cause instanceof ApiError ? cause.message : 'Не удалось загрузить цикл.'
  } finally {
    is_history_loading.value = false
  }
}

async function load_sensor_readings(cycle_id: number): Promise<void> {
  is_loading_sensor_readings.value = true
  try {
    const observations = await api.cycle_observations(cycle_id)
    if (!observations.length) return
    const [names, sensors, ...batches] = await Promise.all([
      api.observation_names(),
      api.sensors({ limit: 1000 }),
      ...observations.map((item) => api.observation_values(item.id)),
    ] as const)
    const channel_names = new Map(names.map((item) => [item.id, item.name]))
    const sensor_names = new Map(sensors.map((item) => [item.id, item.name]))
    sensor_readings.value = observations.flatMap((item, index) => (batches[index] ?? [])
      .map((reading) => ({
        id: reading.id,
        sensor: sensor_names.get(item.sensor) ?? 'Датчик',
        channel: format_channel_label(channel_names.get(reading.val_name) ?? 'Канал'),
        value: reading.val_float ?? reading.val_int ?? reading.val_text ?? '—',
      })))
  } catch {
    sensor_readings_error.value = 'Не удалось загрузить показания датчиков.'
  } finally {
    is_loading_sensor_readings.value = false
  }
}

async function run(is_dry_run = false): Promise<void> {
  const plan = sequence.value?.data
  if (!can_run.value || !plan) return
  is_running.value = true
  run_error.value = ''
  outcome.value = null
  try {
    const answer = await api.make_cycle(plan.id, is_dry_run)
    outcome.value = answer
    if (answer.cycle_id !== null) {
      await show_cycle(answer.cycle_id)
      void cycles.reload()
      if (history.has_loaded.value) void history.reload()
    }
  } catch (cause) {
    run_error.value =
      cause instanceof ApiError ? cause.message : 'Нет связи с системой. Повторите попытку.'
  } finally {
    is_running.value = false
    void retry_application()
  }
}

const alignment_columns: Column[] = [
  { key: 'name', label: 'Пункт', card: 'title' },
  { key: 'station_m', label: 'Вдоль створа, м', numeric: true, precision: 3 },
  { key: 'offset_mm', label: 'Отклонение, мм', numeric: true, precision: 2 },
  { key: 'sigma_mm', label: 'σ, мм', numeric: true, precision: 2 },
  { key: 'u', label: '|q|/σ', numeric: true, precision: 2 },
  { key: 'significant', label: 'Значимое' },
  { key: 'out_of_tolerance', label: 'За допуском' },
]
const alignment_change_columns: Column[] = [
  { key: 'name', label: 'Пункт', card: 'title' },
  { key: 'dq_mm', label: 'Поперечное смещение, мм', numeric: true, precision: 2 },
  { key: 'sigma_mm', label: 'σ, мм', numeric: true, precision: 2 },
  { key: 'u', label: '|Δq|/σ', numeric: true, precision: 2 },
  { key: 'significant', label: 'Значимое' },
]

const alignment_cycle_id = ref<number | ''>('')
const alignment_baseline_id = ref<number | ''>('')
const end_a = ref<number | ''>('')
const end_b = ref<number | ''>('')
const tolerance_mm = ref<number | ''>('')
const is_alignment_running = ref(false)
const alignment_error = ref('')
const alignment = ref<AlignmentResponse | null>(null)

const alignment_request = computed<AlignmentRequest | null>(() => {
  const cycle_id = alignment_cycle_id.value
  const baseline_cycle_id = alignment_baseline_id.value
  const first_point = end_a.value
  const second_point = end_b.value
  if (cycle_id === '' || first_point === '' || second_point === '' || first_point === second_point) return null
  return {
    cycle_id,
    end_a: first_point,
    end_b: second_point,
    tol_mm: tolerance_mm.value === '' ? null : Number(tolerance_mm.value),
    baseline_cycle_id: baseline_cycle_id === '' ? null : baseline_cycle_id,
  }
})
const can_check_alignment = computed(() => !is_alignment_running.value && alignment_request.value !== null)

watch(alignment_request, () => {
  alignment.value = null
  alignment_error.value = ''
})

const yes_no = (value: boolean): string => (value ? 'yes' : 'no')

const alignment_rows = computed(() =>
  (alignment.value?.points ?? []).map((row) => ({
    ...row,
    offset_mm: row.offset_m * 1000,
    sigma_mm: row.sigma_m * 1000,
    significant: yes_no(row.significant),
    out_of_tolerance: yes_no(row.out_of_tolerance),
  })),
)

const alignment_change_rows = computed(() =>
  (alignment.value?.changes ?? []).map((row) => ({
    ...row,
    dq_mm: row.dq_m * 1000,
    sigma_mm: row.sigma_m * 1000,
    significant: yes_no(row.significant),
  })),
)

async function check_alignment(): Promise<void> {
  const request = alignment_request.value
  if (is_alignment_running.value || request === null) return
  is_alignment_running.value = true
  alignment_error.value = ''
  alignment.value = null
  try {
    const result = await api.check_alignment(request)
    if (alignment_request.value === request) alignment.value = result
  } catch (cause) {
    if (alignment_request.value === request) {
      alignment_error.value =
        cause instanceof ApiError ? cause.message : 'Нет связи с системой. Повторите попытку.'
    }
  } finally {
    is_alignment_running.value = false
  }
}

watch(cycle, (loaded) => {
  if (loaded && alignment_cycle_id.value === '') {
    alignment_cycle_id.value = loaded.cycle_id
  }
})

onMounted(() => {
  void schedules.reload()
  void stations.reload()
  void alignment_points.reload()
  void cycles.reload()
  void application.reload()
})
</script>

<template>
  <section>
    <PageHeader title="Цикл измерений" />

    <div class="button-row cycle-modes" role="group" aria-label="Режим работы">
      <button v-for="item in modes" :key="item.id" class="btn"
              :aria-pressed="mode === item.id" @click="mode = item.id">{{ item.label }}</button>
    </div>

    <div v-show="mode === 'run' || is_running || is_cycle_active" class="cycle-workspace">
      <div v-show="mode === 'run' && !is_running && !is_cycle_active" class="panel form">
        <div class="form-grid">
          <label v-if="schedules.data.value.length > 10" class="wide">
            <span class="field-label">Поиск расписания</span>
            <input v-model="schedule_search" type="search" maxlength="100" />
          </label>
          <label class="wide">
            <span class="field-label">Расписание</span>
            <select v-model="schedule_id" :disabled="schedules.is_loading.value">
              <option value="">Выберите расписание</option>
              <option v-if="sequence && !schedule_options.some((item) => item.id === sequence?.data.id)" :value="sequence.data.id">
                {{ sequence.data.name }}
              </option>
              <option v-for="item in schedule_options" :key="item.id" :value="item.id">
                {{ item.name }} · {{ item.start_datetime.slice(11, 16) }}
              </option>
            </select>
          </label>
        </div>
        <dl v-if="sequence" class="cycle-schedule-meta">
          <div><dt>Станция</dt><dd>{{ sequence.station ?? 'Недоступна' }}</dd></div>
          <div><dt>Группы</dt><dd>{{ sequence.groups.map((group) => group.name).join(', ') || '—' }}</dd></div>
          <div><dt>Метод</dt><dd>{{ sequence.method }}</dd></div>
        </dl>
      </div>

      <section class="panel state" :class="{ 'state-wide': is_running || is_cycle_active }" aria-label="Управление обходом">
        <CycleProgress v-if="application.data.value?.reachable && !application.error.value && !application.is_loading.value && !is_progress_unavailable"
                   :settled="!!outcome || !!run_error" @active="update_cycle_active" @unavailable="is_progress_unavailable = true; is_cycle_active = false" />
        <template v-if="!is_cycle_active">
          <p v-if="run_error" class="notice notice-error">{{ run_error }}</p>

          <div v-if="outcome" class="outcome">
            <StatusPill :label="outcome.status" />
            <span>
              Измерено пунктов: {{ outcome.measured_points }}
              <template v-if="outcome.cycle_id !== null"> · Цикл № <strong class="numeric">{{ outcome.cycle_id }}</strong></template>
              <template v-if="outcome.dry_run"> · Тестовый обход без записи</template>
            </span>
            <button v-if="outcome.cycle_id !== null" class="btn" @click="open_outcome">Открыть результат</button>
            <span v-if="outcome.failed?.length">Не измерены: {{ outcome.failed.join(', ') }}</span>
            <span v-if="outcome.skipped?.length">Пропущены: {{ outcome.skipped.join(', ') }}</span>
          </div>

          <div class="state-heading">
            <h2>Запуск</h2>
            <StatusPill :label="is_running || busy ? 'busy'
              : application.error.value || application.data.value?.reachable === false ? 'unreachable'
              : can_run ? 'Готов к запуску' : 'unknown'" />
          </div>
          <p v-if="application.error.value" class="notice notice-error">{{ application.error.value }}</p>
          <p v-else-if="application.data.value?.reachable === false" class="running">Нет связи с приложением измерений.</p>
          <p v-else-if="!is_running && run_blocker" class="running">{{ run_blocker }}</p>
          <p v-if="is_progress_unavailable" class="running">Прогресс обхода недоступен.</p>
          <div class="actions">
            <button v-if="application.error.value || application.data.value?.reachable === false || is_progress_unavailable || busy"
                    class="btn" :disabled="application.is_loading.value" @click="retry_application">Повторить проверку</button>
            <button class="btn btn-primary" :disabled="!can_run" @click="run()">
              Внеочередной обход
            </button>
            <button class="btn" :disabled="!can_run" @click="run(true)">Тестовый обход</button>
          </div>
        </template>
      </section>
    </div>

    <div v-show="mode === 'history'" class="history-workspace">
      <section id="cycle-history" class="panel form history" :class="{ 'history-list-hidden': history_cycle_id !== '' }">
        <form class="button-row" @submit.prevent="search_history">
          <label><span class="field-label">Номер цикла</span><input v-model="history_number" type="number" min="1" class="short-control" /></label>
          <label><span class="field-label">Дата</span><ScheduleDateInput v-model="history_day" is_date_only /></label>
          <button type="submit" class="btn" :disabled="history.is_loading.value">Найти</button>
        </form>
        <p v-if="history_filter_error" class="notice notice-error" role="alert">{{ history_filter_error }}</p>
        <p v-else-if="history.error.value" class="notice notice-error">{{ history.error.value }}</p>
        <p v-else-if="history.is_loading.value">Загружаем циклы…</p>
        <p v-else-if="!history_rows.length">Циклы не найдены</p>
        <ul v-else class="history-list">
          <li v-for="item in history_rows" :key="item.id">
            <button class="btn" :aria-pressed="history_cycle_id === item.id" :disabled="is_running || is_history_loading"
                    @click="show_cycle(item.id)">{{ _format_cycle_label(item) }}</button>
          </li>
        </ul>
        <div v-if="history_page || history.data.value.length > history_page_size" class="button-row">
          <button class="btn" :disabled="history_page === 0 || history.is_loading.value" @click="open_history_page(history_page - 1)">Назад</button>
          <span>Страница {{ history_page + 1 }}</span>
          <button class="btn" :disabled="history.data.value.length <= history_page_size || history.is_loading.value" @click="open_history_page(history_page + 1)">Далее</button>
        </div>
      </section>
      <section v-if="history_cycle_id !== ''" class="history-detail" aria-label="Результат цикла">
        <button class="btn history-back" :disabled="is_history_loading" @click="show_cycle('')">К списку циклов</button>
        <p v-if="history_error" class="notice notice-error">{{ history_error }}</p>
        <p v-else-if="is_history_loading && !cycle">Загружаем результат…</p>
        <div v-if="cycle" class="button-row history-result">
          <h2>{{ _format_cycle_label({ id: cycle.cycle_id, date: cycle.date }) }}</h2>
          <button class="btn" @click="alignment_cycle_id = cycle.cycle_id; mode = 'alignment'">Проверить створность</button>
        </div>
        <p v-if="cycle_station_label">Станция · {{ cycle_station_label }}</p>
      <DataTable
        v-if="cycle"
        :columns="result_columns"
        :rows="result_rows"
        row_key="measurement_id"
        empty_message="В цикле нет измерений"
      />
      <section v-if="cycle" class="panel form readings">
        <h2>Показания датчиков</h2>
        <p v-if="sensor_readings_error" class="notice notice-error">{{ sensor_readings_error }}</p>
        <p v-else-if="is_loading_sensor_readings">Загружаем показания…</p>
        <p v-else-if="!sensor_readings.length">В этом цикле показания датчиков не сохранены.</p>
        <DataTable v-else :columns="sensor_columns" :rows="sensor_readings" row_key="id" />
      </section>

      </section>
    </div>
    <section v-show="mode === 'alignment'" class="panel form alignment">
      <h2 class="section-title">Проверка створности</h2>
      <div class="alignment-fields">
      <div class="form-grid">
        <label class="wide">
          <span class="field-label">Цикл</span>
          <select v-model="alignment_cycle_id">
            <option value="">Выберите…</option>
            <option v-for="item in alignment_cycles" :key="item.id" :value="item.id">
              {{ _format_cycle_label(item) }}
            </option>
          </select>
        </label>
        <label class="compact">
          <span class="field-label">Начало створа</span>
          <select v-model="end_a">
            <option value="">Выберите…</option>
            <option v-for="point in alignment_points.data.value" :key="point.id" :value="point.id">
              {{ point.name }}
            </option>
          </select>
        </label>
        <label class="compact">
          <span class="field-label">Конец створа</span>
          <select v-model="end_b">
            <option value="">Выберите…</option>
            <option v-for="point in alignment_points.data.value" :key="point.id" :value="point.id">
              {{ point.name }}
            </option>
          </select>
        </label>
        <label>
          <span class="field-label">Допуск, мм</span>
          <input v-model.number="tolerance_mm" class="short-control" type="number" min="0" step="0.1" inputmode="decimal" />
        </label>
        <label class="compact">
          <span class="field-label">Сравнить с циклом</span>
          <select v-model="alignment_baseline_id">
            <option value="">Без сравнения</option>
            <option
              v-for="item in alignment_cycles"
              :key="item.id"
              :value="item.id"
              :disabled="item.id === alignment_cycle_id"
            >
              {{ _format_cycle_label(item) }}
            </option>
          </select>
        </label>
      </div>
      <div class="actions">
        <button class="btn btn-primary" :disabled="!can_check_alignment" @click="check_alignment()">
          {{ is_alignment_running ? 'Проверяем…' : 'Проверить створность' }}
        </button>
      </div>
      </div>

    <p v-if="alignment_error" class="notice notice-error">{{ alignment_error }}</p>

    <template v-if="alignment">
      <div class="panel outcome">
        <StatusPill :label="alignment.n_out_of_tolerance > 0 ? 'out of tolerance' : 'in tolerance'" />
        <span>
          Длина створа
          <strong class="numeric">{{ alignment.length_m.toFixed(3) }} м</strong>,
          максимальное отклонение
          <strong class="numeric">{{ (alignment.max_abs_offset_m * 1000).toFixed(2) }} мм</strong>,
          {{ alignment.n_significant }} — значимых отклонений,
          {{ alignment.n_out_of_tolerance }} — за допуском
        </span>
        <span class="running">Точность уравнивания: σ₀ {{ alignment.sigma0.toFixed(3) }}</span>
      </div>
      <p v-if="alignment.warnings.length" class="notice">Проверьте исходные пункты и качество уравнивания.</p>
      <DataTable
        :columns="alignment_columns"
        :rows="alignment_rows"
        row_key="point_id"
        empty_message="Между опорными пунктами нет измеренных точек"
      />
      <DataTable
        v-if="alignment.changes"
        :columns="alignment_change_columns"
        :rows="alignment_change_rows"
        row_key="point_id"
        empty_message="В этих циклах нет общих пунктов"
      />
    </template>
    </section>
  </section>
</template>

<style scoped>
.cycle-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 12px;
  align-items: start;
}

.cycle-modes { margin-bottom: 12px; }
.cycle-modes [aria-pressed='true'], .history-list [aria-pressed='true'] { background: var(--selection-bg); }
.state-wide { grid-column: 1 / -1; }
.history-workspace {
  display: grid;
  grid-template-columns: minmax(250px, 30%) minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}
.history-detail { min-width: 0; }
.history-back { display: none; }
.history form { align-items: end; }
.history-list { display: grid; gap: 4px; padding: 0; list-style: none; }
.history-list .btn { width: 100%; justify-content: flex-start; }
.history form label { min-width: 0; }
.history-result h2 { font-size: 16px; }

.state {
  margin-bottom: 14px;
  padding: 14px;
  border-left: 3px solid var(--accent);
}

.state-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.state p { margin: 6px 0 0; }
.state h2, .form h2 { font-size: 16px; }
.form h2 { margin-bottom: 10px; }
.alignment-fields { margin-top: 12px; }
.alignment summary { cursor: pointer; }
.readings { margin-top: 14px; }
.readings h2 { font-size: 15px; margin-bottom: 8px; }

.running {
  color: var(--text-secondary);
  font-size: 12px;
}

.form {
  margin-bottom: 14px;
  padding: 14px 16px;
}


.cycle-schedule-meta { display: grid; gap: 8px; margin: 12px 0 0; overflow-wrap: anywhere; }
.cycle-schedule-meta dt { color: var(--text-secondary); font-size: 12px; }
.cycle-schedule-meta dd { margin: 0; }

.section-title {
  margin: 0 0 10px;
  font-size: 14px;
}


.outcome {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
  padding: 10px 14px;
}

@media (max-width: 820px) {
  .cycle-workspace, .history-workspace { display: block; }
  .history-list-hidden { display: none; }
  .history-back { display: inline-flex; margin-bottom: 10px; }
  .cycle-workspace .state { position: sticky; bottom: 0; z-index: 1; background: var(--surface); margin-bottom: 0; }
}
</style>
