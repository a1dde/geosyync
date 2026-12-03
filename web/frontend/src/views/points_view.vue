<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import type { MeasurementCycle, Point, PointCurrent, PointStatus, TpsStation } from '@/api/types'
import DataTable, { type Column } from '@/components/data_table.vue'
import ModalDialog from '@/components/modal_dialog.vue'
import PageHeader from '@/components/page_header.vue'
import PointEditor from '@/components/point_editor.vue'
import StatusPill from '@/components/status_pill.vue'
import { use_resource } from '@/composables/use_resource'
import { use_session_selection } from '@/composables/use_session_selection'
import { use_instrument_action } from '@/composables/use_instrument_action'
import { format_cycle_date, format_status_label } from '@/domain/operator_text'

const props = defineProps<{ record_id?: number | null }>()

/** Every column of the points table, in the order the schema declares them. */
const columns: Column[] = [
  { key: 'name', label: 'Название', card: 'title' },
  { key: 'status_label', label: 'Роль пункта' },
  { key: 'work_status', label: 'Состояние' },
  { key: 'init_northing', label: 'N₀, м', numeric: true, precision: 3 },
  { key: 'init_easting', label: 'E₀, м', numeric: true, precision: 3 },
  { key: 'init_height', label: 'H₀, м', numeric: true, precision: 3 },
  { key: 'hv', label: 'Высота призмы, м', numeric: true, precision: 3 },
  { key: 'prefix', label: 'Начало имени', card: false },
  { key: 'base_name', label: 'Номер пункта', numeric: true, precision: 0, card: false },
  { key: 'postfix', label: 'Окончание имени', card: false },
  { key: 'm_in_mm', label: 'σN, мм', numeric: true, precision: 1, card: false },
  { key: 'm_ie_mm', label: 'σE, мм', numeric: true, precision: 1, card: false },
  { key: 'm_iH_mm', label: 'σH, мм', numeric: true, precision: 1, card: false },
  { key: 'reflector_const', label: 'Постоянная призмы, м', numeric: true, precision: 4, card: false },
  { key: 'create_cycle', label: 'Цикл создания', numeric: true, precision: 0, card: false },
  { key: 'decrease_cycle', label: 'Цикл вывода из работы', numeric: true, precision: 0, card: false },
]

/** Sort keys are real columns: the backend refuses anything else. */
const sort_columns = [
  ['name', 'Название'],
  ['base_name', 'Номер пункта'],
  ['prefix', 'Начало имени'],
  ['init_northing', 'Исходный север'],
  ['init_easting', 'Исходный восток'],
  ['init_height', 'Исходная высота'],
  ['hv', 'Высота призмы'],
  ['status', 'Роль пункта'],
  ['create_cycle', 'Цикл создания'],
] as const

const search = ref('')
const order_by = ref('name')
const is_descending = ref(false)
const status_filter = ref<number | ''>('')
const selected_id = use_session_selection<number | null>('point', null)
const is_creating = ref(false)
const saved = ref('')
const is_learn_open = ref(false)
const learn_setup = ref('')
const learn_cycle = ref('')
const learn_error = ref('')
const learn_preview = ref<Awaited<ReturnType<typeof api.preview_learn>> | null>(null)
const is_saving_learn = ref(false)
const is_height_open = ref(false)
const height_setup = ref<number | ''>('')
const height_point = ref<Point | null>(null)
const height_result = ref<Awaited<ReturnType<typeof api.preview_instrument_height>> | null>(null)
const height_error = ref('')
const is_saving_height = ref(false)
const posit_target = ref<Point | null>(null)
const posit_setup = ref('')
const posit_error = ref('')
const { is_running: is_instrument_action_running, run: run_instrument_action } = use_instrument_action()

const statuses = use_resource(
  () => api.point_statuses({ limit: 100, order_by: 'id' }),
  [] as PointStatus[],
)

// Needed by the editor: create and decrease cycles are references, not free text.
const cycles = use_resource(
  () => api.measurement_cycles({ limit: 200, order_by: 'id', descending: true }),
  [] as MeasurementCycle[],
)

const points = use_resource(
  () =>
    api.points({
      limit: 200,
      search: search.value.trim() || undefined,
      order_by: order_by.value,
      descending: is_descending.value,
      // Sorting and filtering are done by the database, never in the browser.
      where: status_filter.value === '' ? [] : [`status:${status_filter.value}`],
    }),
  [] as Point[],
)
const tps_stations = use_resource(() => api.tps_stations(), [] as TpsStation[])

const status_names = computed(() => {
  const map = new Map<number, string>()
  for (const status of statuses.data.value) {
    map.set(status.id, format_status_label(status.name))
  }
  return map
})

/** Sigmas are stored in metres and shown in millimetres, as in the desktop UI. */
const rows = computed(() =>
  points.data.value.map((point) => ({
    ...point,
    status_label: status_names.value.get(point.status) ?? '—',
    work_status: point.decrease_cycle === null ? 'В работе' : 'Выведен из работы',
    m_in_mm: point.m_in === null ? null : point.m_in * 1000,
    m_ie_mm: point.m_ie === null ? null : point.m_ie * 1000,
    m_iH_mm: point.m_iH === null ? null : point.m_iH * 1000,
  })),
)

const linked_point = ref<Point | null>(null)
const link_error = ref('')
const selected = computed(() => points.data.value.find((point) => point.id === selected_id.value)
  ?? (linked_point.value?.id === selected_id.value ? linked_point.value : null))

watch(() => props.record_id, async (record_id, _, on_cleanup) => {
  if (!record_id) return
  is_creating.value = false
  selected_id.value = record_id
  linked_point.value = null
  link_error.value = ''
  let cancelled = false
  on_cleanup(() => { cancelled = true })
  try {
    const point = await api.point(record_id)
    if (!cancelled) linked_point.value = point
  } catch (cause) {
    if (!cancelled && selected_id.value === record_id && !selected.value) {
      link_error.value = cause instanceof ApiError ? cause.message : 'Не удалось открыть пункт.'
    }
  }
}, { immediate: true })
const current = ref<PointCurrent | null>(null)
const current_error = ref('')
const is_current_loading = ref(false)

watch(selected, async (point, _, on_cleanup) => {
  current.value = null
  current_error.value = ''
  is_current_loading.value = point !== null
  if (!point) return
  let stale = false
  on_cleanup(() => { stale = true })
  try {
    const result = await api.point_current(point.id)
    if (!stale) current.value = result
  } catch (cause) {
    if (!stale) current_error.value = cause instanceof ApiError ? cause.message : 'Не удалось загрузить последние координаты.'
  } finally {
    if (!stale) is_current_loading.value = false
  }
})

/** The panel edits a point or creates one; it never does both at once. */
const editing = computed(() => is_creating.value || selected.value !== null)
const point_editor = ref<InstanceType<typeof PointEditor> | null>(null)

function select(row: Record<string, unknown>): void {
  if (point_editor.value?.can_discard() === false) return
  link_error.value = ''
  is_creating.value = false
  saved.value = ''
  const record_id = Number(row.id)
  selected_id.value = selected_id.value === record_id ? null : record_id
  linked_point.value = points.data.value.find((point) => point.id === selected_id.value) ?? null
}

function start_creating(): void {
  if (is_creating.value || point_editor.value?.can_discard() === false) return
  link_error.value = ''
  selected_id.value = null
  saved.value = ''
  is_creating.value = true
}

const relay_target = ref<Point | null>(null)
const is_saving_relay = ref(false)
const relay_error = ref('')
const relay_name = ref({ prefix: '', base_name: 0, postfix: 'r' })
const delete_target = ref<Point | null>(null)
const is_deleting = ref(false)
const delete_error = ref('')

function open_delete(): void {
  delete_error.value = ''
  delete_target.value = selected.value
}

async function confirm_delete(): Promise<void> {
  const point = delete_target.value
  if (!point || is_deleting.value) return
  is_deleting.value = true
  delete_error.value = ''
  try {
    await api.delete_point(point.id)
    if (selected_id.value === point.id) close_editor()
    if (linked_point.value?.id === point.id) linked_point.value = null
    points.data.value = points.data.value.filter((row) => row.id !== point.id)
    delete_target.value = null
    saved.value = `Пункт «${point.name}» удалён`
    await points.reload()
  } catch (cause) {
    delete_error.value = cause instanceof ApiError && cause.status === 409
      ? 'Пункт используется в других записях. Сохраните его историю, выведя пункт из работы.'
      : cause instanceof ApiError ? cause.message : 'Не удалось удалить пункт.'
  } finally {
    is_deleting.value = false
  }
}

function relay(): void {
  if (!selected.value) return
  relay_name.value = { prefix: selected.value.prefix ?? '', base_name: selected.value.base_name, postfix: 'r' }
  relay_error.value = ''
  relay_target.value = selected.value
}

async function confirm_relay(): Promise<void> {
  const old = relay_target.value
  if (!old || is_saving_relay.value) return
  is_saving_relay.value = true
  relay_error.value = ''
  try {
    const created = await api.relay_point(old.id, {
      prefix: relay_name.value.prefix || null,
      base_name: Number(relay_name.value.base_name),
      postfix: relay_name.value.postfix || null,
    })
    relay_target.value = null
    await points.reload()
    selected_id.value = created.id
    saved.value = `Пункт «${old.name}» выведен из работы. В группах его заменил «${created.name}».`
  } catch (cause) {
    relay_error.value = cause instanceof ApiError ? cause.message : 'Не удалось заменить пункт.'
  } finally {
    is_saving_relay.value = false
  }
}

function learn(): void {
  if (selected.value === null) {
    saved.value = 'Выберите пункт для обучения.'
    return
  }
  learn_setup.value = ''
  learn_cycle.value = ''
  learn_error.value = ''
  learn_preview.value = null
  is_learn_open.value = true
}

async function preview_learn(): Promise<void> {
  if (!selected.value || !learn_setup.value || !learn_cycle.value) {
    learn_error.value = 'Выберите станцию и цикл измерений.'
    return
  }
  const target = { point_id: selected.value.id, setup_id: Number(learn_setup.value), cycle_id: Number(learn_cycle.value) }
  learn_error.value = ''
  learn_preview.value = null
  try {
    learn_preview.value = await run_instrument_action(() => api.preview_learn(target)) ?? null
  } catch (cause) { learn_error.value = cause instanceof ApiError ? cause.message : 'Не удалось выполнить обучение пункта.' }
}

async function confirm_learn(): Promise<void> {
  const preview = learn_preview.value
  if (!preview || is_saving_learn.value) return
  learn_error.value = ''
  is_saving_learn.value = true
  try {
    await api.confirm_learn({ preview, accept_as_null: preview.updates_null })
    is_learn_open.value = false
    const name = points.data.value.find((point) => point.id === preview.target.point_id)?.name
    saved.value = name ? `Измерение пункта «${name}» сохранено` : 'Измерение сохранено'
    await points.reload()
  } catch (cause) {
    learn_error.value = cause instanceof ApiError ? cause.message : 'Не удалось сохранить измерение.'
  } finally {
    is_saving_learn.value = false
  }
}

function open_instrument_height(): void {
  if (!selected.value || selected.value.decrease_cycle !== null) return
  height_point.value = selected.value
  height_setup.value = ''
  height_result.value = null
  height_error.value = ''
  is_height_open.value = true
}

async function measure_instrument_height(): Promise<void> {
  const setup_id = height_setup.value
  const point = height_point.value
  if (setup_id === '' || !point || is_saving_height.value) return
  height_error.value = ''
  height_result.value = null
  try {
    height_result.value = await run_instrument_action(() => api.preview_instrument_height(setup_id, point.id)) ?? null
  } catch (cause) {
    height_error.value = cause instanceof ApiError ? cause.message : 'Не удалось измерить высоту прибора.'
  }
}

async function save_instrument_height(): Promise<void> {
  const result = height_result.value
  if (!result || is_saving_height.value || is_instrument_action_running.value) return
  is_saving_height.value = true
  height_error.value = ''
  try {
    await api.update_tps_setup(result.setup_id, { hi: result.instrument_height_m })
    is_height_open.value = false
    saved.value = `Высота прибора сохранена: ${result.instrument_height_m.toFixed(3)} м`
    await tps_stations.reload()
  } catch (cause) {
    height_error.value = cause instanceof ApiError ? cause.message : 'Не удалось сохранить высоту прибора.'
  } finally {
    is_saving_height.value = false
  }
}

function posit_to(): void {
  if (!selected.value || selected.value.decrease_cycle !== null) return
  posit_setup.value = ''
  posit_error.value = ''
  posit_target.value = selected.value
}

async function confirm_posit_to(): Promise<void> {
  const point = posit_target.value
  if (!point || !posit_setup.value) return
  posit_error.value = ''
  try {
    const aimed = await run_instrument_action(async () => {
      await api.posit_to({ point_id: point.id, setup_id: Number(posit_setup.value) })
      return true
    })
    if (!aimed) return
    posit_target.value = null
    saved.value = `Тахеометр наведён на «${point.name}»`
  } catch (cause) {
    posit_error.value = cause instanceof ApiError ? cause.message : 'Не удалось навести прибор.'
  }
}

function close_editor(): void {
  is_creating.value = false
  selected_id.value = null
}

async function handle_point_saved(point: Point): Promise<void> {
  if (linked_point.value?.id === point.id) linked_point.value = point
  await points.reload()
  is_creating.value = false
  selected_id.value = point.id
  linked_point.value = point
  saved.value = points.data.value.some((row) => row.id === point.id)
    ? `Пункт «${point.name}» сохранён`
    : `Пункт «${point.name}» сохранён. Чтобы увидеть его, измените фильтр.`
}

onMounted(async () => {
  await Promise.all([statuses.reload(), cycles.reload(), tps_stations.reload()])
  await points.reload()
})

watch([search, order_by, is_descending, status_filter], () => {
  void points.reload()
})
</script>

<template>
  <section>
    <PageHeader title="Пункты">
      <template #actions>
        <button class="btn btn-primary" @click="start_creating()">Новый пункт</button>
        <button class="btn" :disabled="points.is_loading.value" @click="points.reload()">
          Обновить
        </button>
      </template>
    </PageHeader>

    <div class="controls">
      <label class="point-search">
        <span class="field-label">Поиск пунктов</span>
        <input v-model="search" type="search" maxlength="100" placeholder="Название пункта" />
      </label>
      <label>
        <span class="field-label">Сортировка</span>
        <select v-model="order_by">
          <option v-for="[key, label] in sort_columns" :key="key" :value="key">
            {{ label }}
          </option>
        </select>
      </label>
      <label>
        <span class="field-label">Порядок</span>
        <select v-model="is_descending">
          <option :value="false">По возрастанию</option>
          <option :value="true">По убыванию</option>
        </select>
      </label>
      <label>
        <span class="field-label">Роль пункта</span>
        <select v-model="status_filter">
          <option value="">Все</option>
          <option v-for="status in statuses.data.value" :key="status.id" :value="status.id">
            {{ format_status_label(status.name) }}
          </option>
        </select>
      </label>
    </div>

    <p v-if="points.error.value || link_error" class="notice notice-error">{{ points.error.value || link_error }}</p>
    <p v-else-if="saved" class="notice">{{ saved }}</p>

    <div class="layout">
      <DataTable
        :columns="columns"
        :rows="rows"
        row_key="id"
        :selected_key="selected_id"
        empty_message="Нет пунктов по этому фильтру"
        @select="select"
      >
        <template #cell-status_label="{ value }">
          <StatusPill :label="String(value)" />
        </template>
      </DataTable>

      <PointEditor
        v-if="editing"
        ref="point_editor"
        :point="selected"
        :statuses="statuses.data.value"
        :cycles="cycles.data.value"
        :points="points.data.value"
        @saved="handle_point_saved"
        @cancelled="close_editor"
      >
        <template v-if="selected" #coordinates>
          <div class="wide point-coordinates" aria-live="polite">
            <table>
              <thead><tr><th scope="col">Координаты</th><th scope="col">N, м</th><th scope="col">E, м</th><th scope="col">H, м</th></tr></thead>
              <tbody class="numeric">
                <tr><th scope="row">Исходные</th><td>{{ selected.init_northing.toFixed(4) }}</td><td>{{ selected.init_easting.toFixed(4) }}</td><td>{{ selected.init_height.toFixed(4) }}</td></tr>
                <tr><th scope="row">Последние</th><td>{{ current?.northing.toFixed(4) ?? '—' }}</td><td>{{ current?.easting.toFixed(4) ?? '—' }}</td><td>{{ current?.height.toFixed(4) ?? '—' }}</td></tr>
              </tbody>
            </table>
            <p v-if="current" class="hint">Цикл № {{ current.cycle_id }} · {{ format_cycle_date(current.measured_at) }}</p>
            <p v-else-if="current_error" class="notice notice-error">{{ current_error }}</p>
            <p v-else class="hint">{{ is_current_loading ? 'Загружаем последние координаты…' : 'Координаты ещё не измерены.' }}</p>
          </div>
        </template>
        <template v-if="selected" #tools>
          <div class="point-tools button-row">
            <button class="btn" type="button" :disabled="selected.decrease_cycle !== null || is_instrument_action_running" @click="posit_to">Навести</button>
            <button class="btn" type="button" :disabled="selected.decrease_cycle !== null || is_instrument_action_running" @click="learn">Learn</button>
            <button class="btn" type="button" :disabled="selected.decrease_cycle !== null || is_instrument_action_running" @click="open_instrument_height">Высота прибора</button>
            <details class="point-maintenance">
              <summary>Управление пунктом</summary>
              <button class="btn" type="button" :disabled="selected.reclaimed_to !== null || selected.decrease_cycle !== null" @click="relay">Заменить пункт</button>
              <button class="btn" type="button" :disabled="is_instrument_action_running" @click="open_delete">Удалить пункт</button>
            </details>
          </div>
        </template>
      </PointEditor>
    </div>
    <ModalDialog v-if="delete_target" title_id="delete-point-title" :is_busy="is_deleting" @dismiss="delete_target = null">
        <h2 id="delete-point-title">Удалить пункт «{{ delete_target.name }}»?</h2>
        <p v-if="delete_error" class="notice notice-error" role="alert">{{ delete_error }}</p>
        <div class="actions">
          <button class="btn" type="button" :disabled="is_deleting" @click="delete_target = null">Отмена</button>
          <button class="btn btn-primary" type="button" :disabled="is_deleting" @click="confirm_delete">Удалить</button>
        </div>
    </ModalDialog>
    <ModalDialog v-if="is_height_open" title_id="instrument-height-title" :is_busy="is_instrument_action_running || is_saving_height" @dismiss="is_height_open = false">
        <h2 id="instrument-height-title">Измерение высоты прибора</h2>
        <p class="hint">Опорный пункт: {{ height_point?.name }}. Наведитесь на призму в круге I.</p>
        <label>
          <span class="field-label">Станция тахеометра</span>
          <select v-model="height_setup" :disabled="is_instrument_action_running || is_saving_height" @change="height_result = null; height_error = ''">
            <option value="">Выберите станцию</option>
            <option v-for="setup in tps_stations.data.value.filter((item) => item.pts_id !== height_point?.id)" :key="setup.id" :value="setup.id">
              {{ setup.setup_pnt.name }} · {{ setup.northing?.toFixed(2) }}, {{ setup.easting?.toFixed(2) }}
            </option>
          </select>
        </label>
        <p v-if="height_result" class="numeric" aria-live="polite">
          Высота {{ height_result.instrument_height_m.toFixed(3) }} м · Вертикальный угол {{ height_result.v_dir.toFixed(6) }} рад
        </p>
        <p v-if="height_error" class="notice notice-error">{{ height_error }}</p>
        <div class="actions">
          <button class="btn" :disabled="height_setup === '' || is_instrument_action_running || is_saving_height" @click="measure_instrument_height">Снять угол</button>
          <button v-if="height_result" class="btn btn-primary" :disabled="is_instrument_action_running || is_saving_height" @click="save_instrument_height">Сохранить высоту</button>
          <button class="btn" :disabled="is_instrument_action_running || is_saving_height" @click="is_height_open = false">Отмена</button>
        </div>
    </ModalDialog>
    <ModalDialog v-if="is_learn_open" title_id="learn-title" :is_busy="is_instrument_action_running || is_saving_learn" @dismiss="is_learn_open = false">
        <h2 id="learn-title">Обучение пункта</h2>
        <p class="hint">{{ selected?.name }}</p>
        <label>
          <span class="field-label">Станция тахеометра</span>
          <select v-model="learn_setup" :disabled="is_instrument_action_running || is_saving_learn" @change="learn_preview = null; learn_error = ''">
            <option value="">Выберите ориентированную станцию</option>
            <option v-for="setup in tps_stations.data.value.filter((item) => item.zerodir !== null && item.pts_id !== selected?.id)" :key="setup.id" :value="String(setup.id)">
              {{ setup.setup_pnt.name }} · {{ setup.northing?.toFixed(2) }}, {{ setup.easting?.toFixed(2) }}
            </option>
          </select>
        </label>
        <label>
          <span class="field-label">Цикл измерений</span>
          <select v-model="learn_cycle" :disabled="is_instrument_action_running || is_saving_learn" @change="learn_preview = null; learn_error = ''">
            <option value="">Выберите цикл</option>
            <option v-for="cycle in cycles.data.value" :key="cycle.id" :value="String(cycle.id)">{{ format_cycle_date(cycle.date) }} · Цикл № {{ cycle.id }}</option>
          </select>
        </label>
        <p class="hint">Перед измерением наведите тахеометр на призму.</p>
        <div v-if="learn_preview" aria-live="polite">
          <p class="numeric">
            N {{ learn_preview.displacement.northing.toFixed(4) }} м ·
            E {{ learn_preview.displacement.easting.toFixed(4) }} м ·
            H {{ learn_preview.displacement.height.toFixed(4) }} м
          </p>
          <template v-if="learn_preview.updates_null">
            <p class="numeric">
              Сейчас: N {{ learn_preview.initial_coordinates.init_northing.toFixed(4) }} м ·
              E {{ learn_preview.initial_coordinates.init_easting.toFixed(4) }} м ·
              H {{ learn_preview.initial_coordinates.init_height.toFixed(4) }} м
            </p>
            <p class="numeric">
              Разность: ΔN {{ (learn_preview.displacement.northing - learn_preview.initial_coordinates.init_northing).toFixed(4) }} м ·
              ΔE {{ (learn_preview.displacement.easting - learn_preview.initial_coordinates.init_easting).toFixed(4) }} м ·
              ΔH {{ (learn_preview.displacement.height - learn_preview.initial_coordinates.init_height).toFixed(4) }} м
            </p>
            <p class="hint">Сохранение установит измеренные координаты как Null; смещение этой первой эпохи будет нулевым. Проверьте разность перед подтверждением.</p>
          </template>
          <p v-else class="numeric">
            ΔN {{ (learn_preview.displacement.n_disp * 1000).toFixed(1) }} мм ·
            ΔE {{ (learn_preview.displacement.e_disp * 1000).toFixed(1) }} мм ·
            ΔH {{ (learn_preview.displacement.H_disp * 1000).toFixed(1) }} мм
          </p>
        </div>
        <p v-if="learn_error" class="notice notice-error">{{ learn_error }}</p>
        <div class="actions">
          <button class="btn" :disabled="!learn_setup || !learn_cycle || is_instrument_action_running || is_saving_learn" @click="preview_learn">
            {{ learn_preview ? 'Измерить заново' : 'Измерить и проверить' }}
          </button>
          <button v-if="learn_preview" class="btn btn-primary" :disabled="is_instrument_action_running || is_saving_learn" @click="confirm_learn">
            {{ is_saving_learn ? 'Сохраняем…' : learn_preview.updates_null ? 'Установить как Null и сохранить' : 'Сохранить измерение' }}
          </button>
          <button class="btn" :disabled="is_instrument_action_running || is_saving_learn" @click="is_learn_open = false">Отмена</button>
        </div>
    </ModalDialog>
    <ModalDialog v-if="relay_target" title_id="relay-title" :is_busy="is_saving_relay" @dismiss="relay_target = null">
        <h2 id="relay-title">Замена пункта</h2>
        <p class="hint">Пункт «{{ relay_target.name }}» выйдет из работы, его история сохранится. Замена получит исходные координаты и место в группах.</p>
        <div class="form-grid" style="--field-columns: 3">
          <label><span class="field-label">Начало имени</span><input v-model="relay_name.prefix" :disabled="is_saving_relay" /></label>
          <label><span class="field-label">Номер</span><input v-model.number="relay_name.base_name" class="short-control" type="number" :disabled="is_saving_relay" /></label>
          <label><span class="field-label">Окончание имени</span><input v-model="relay_name.postfix" :disabled="is_saving_relay" /></label>
        </div>
        <p v-if="relay_error" class="notice notice-error">{{ relay_error }}</p>
        <div class="actions">
          <button class="btn btn-primary" :disabled="is_saving_relay" @click="confirm_relay">Заменить пункт</button>
          <button class="btn" :disabled="is_saving_relay" @click="relay_target = null">Отмена</button>
        </div>
    </ModalDialog>
    <ModalDialog v-if="posit_target" title_id="posit-title" :is_busy="is_instrument_action_running" @dismiss="posit_target = null">
        <h2 id="posit-title">Наведение на пункт</h2>
        <p class="hint">{{ posit_target.name }}</p>
        <label>
          <span class="field-label">Станция тахеометра</span>
          <select v-model="posit_setup" :disabled="is_instrument_action_running">
            <option value="">Выберите ориентированную станцию</option>
            <option v-for="setup in tps_stations.data.value.filter((item) => item.zerodir !== null && item.pts_id !== posit_target?.id)" :key="setup.id" :value="String(setup.id)">
              {{ setup.setup_pnt.name }} · {{ setup.northing?.toFixed(2) }}, {{ setup.easting?.toFixed(2) }}
            </option>
          </select>
        </label>
        <p v-if="posit_error" class="notice notice-error">{{ posit_error }}</p>
        <div class="actions">
          <button class="btn btn-primary" :disabled="!posit_setup || is_instrument_action_running" @click="confirm_posit_to">Навести</button>
          <button class="btn" :disabled="is_instrument_action_running" @click="posit_target = null">Отмена</button>
        </div>
    </ModalDialog>
  </section>
</template>

<style scoped>
.point-coordinates { overflow-x: auto; }
.point-coordinates table { width: 100%; border-collapse: collapse; font-size: 12px; }
.point-coordinates th, .point-coordinates td { padding: 4px; text-align: right; }
.point-coordinates th:first-child { text-align: left; }

.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: end;
  margin-bottom: 8px;
}

.point-tools { width: 100%; }
.point-maintenance { width: 100%; }
.point-maintenance summary { cursor: pointer; margin-bottom: 4px; }
.point-maintenance button { margin: 0 6px 4px 0; }

.controls label { min-width: 140px; }
.point-search { flex: 1 1 200px; max-width: 340px; }

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

/* The editor column exists only while an editor is open, and only on wide screens;
   phones and tablets get the editor as a sheet. */
@media (min-width: 1025px) {
  .layout:has(> aside) {
    grid-template-columns: minmax(0, 1fr) 340px;
  }
}


@media (max-width: 820px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .controls label {
    flex: 1;
    min-width: 120px;
  }
}
</style>
