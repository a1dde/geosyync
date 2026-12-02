<script setup lang="ts">
import { format_method_label } from '@/domain/operator_text'
/**
 * Creates or edits a measurement sequence.
 *
 * The repetition interval is entered as a value and a unit, then stored in
 * `period_seconds` as whole seconds.
 */
import { computed, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import type { CycleSequence, CycleSequenceWrite, Group, Method } from '@/api/types'
import EditorPanel from '@/components/editor_panel.vue'
import ScheduleDateInput from '@/components/schedule_date_input.vue'
import { use_draft_fields } from '@/composables/use_draft_fields'
import {
  MAX_INTERVAL_SECONDS,
  INTERVAL_UNITS,
  calculate_interval_seconds,
  type IntervalUnit,
  convert_period_to_seconds,
  convert_seconds_to_period,
  convert_seconds_to_value_unit,
} from '@/domain/interval'

const props = withDefaults(defineProps<{
  sequence: CycleSequence | null
  methods: Method[]
  stations?: { id: number; label: string }[]
  setup_id?: number | null
  groups?: Group[]
  members?: Group[]
}>(), {
  groups: () => [],
  members: () => [],
})
const emit = defineEmits<{ saved: [sequence: CycleSequence]; cancelled: [] }>()

function _build_draft(sequence: CycleSequence | null): Record<string, string> {
  if (sequence === null) {
    return {
      name: '',
      interval_value: '1',
      interval_unit: 'h',
      start_time: '',
      enabled: '1',
      continuously: '1',
      method: '',
      setup_id: '',
    }
  }
  const seconds = convert_period_to_seconds(sequence.period_seconds)
  const interval = convert_seconds_to_value_unit(seconds ?? 3600)
  return {
    name: sequence.name,
    interval_value: String(interval.value),
    interval_unit: interval.unit,
    start_time: sequence.start_datetime.slice(11, 16),
    enabled: String(sequence.enabled),
    continuously: String(sequence.continuously),
    method: String(sequence.method),
    setup_id: props.setup_id == null ? '' : String(props.setup_id),
  }
}

const draft = ref(_build_draft(props.sequence))
const fields = use_draft_fields(draft)
const failure = ref('')
const is_saving = ref(false)
const subscribed = ref<number[]>([])
const available_ids = ref<number[]>([])
const subscribed_ids = ref<number[]>([])

const is_creating = computed(() => props.sequence === null)

function reset_draft(): void {
  draft.value = _build_draft(props.sequence)
  const known_ids = new Set(props.groups.map((group) => group.id))
  subscribed.value = [...new Set(props.members.map((group) => group.id))]
    .filter((record_id) => known_ids.has(record_id))
  available_ids.value = []
  subscribed_ids.value = []
  fields.clear()
  failure.value = ''
}

watch(
  [
    () => props.sequence?.id ?? null,
    () => props.groups.map((group) => group.id).join(','),
    () => props.members.map((group) => group.id).join(','),
  ],
  reset_draft,
)
reset_draft()

watch(() => props.setup_id, (record_id) => {
  draft.value.setup_id = record_id == null ? '' : String(record_id)
})

const available_groups = computed(() =>
  props.groups.filter((group) => !subscribed.value.includes(group.id)),
)
const subscribed_groups = computed(() =>
  props.groups.filter((group) => subscribed.value.includes(group.id)),
)

function subscribe(): void {
  const allowed = new Set(available_groups.value.map((group) => group.id))
  for (const record_id of available_ids.value.filter((record_id) => allowed.has(record_id))) {
    if (!subscribed.value.includes(record_id)) subscribed.value.push(record_id)
  }
  available_ids.value = []
}

function unsubscribe(): void {
  const allowed = new Set(subscribed_groups.value.map((group) => group.id))
  const remove = new Set(subscribed_ids.value.filter((record_id) => allowed.has(record_id)))
  subscribed.value = subscribed.value.filter((record_id) => !remove.has(record_id))
  subscribed_ids.value = []
}

function _build_payload(): CycleSequenceWrite | null {
  fields.clear()

  const name = fields.require_text('name', 'Название')
  const seconds = calculate_interval_seconds(draft.value.interval_value, draft.value.interval_unit as IntervalUnit)
  if (!Number.isFinite(seconds)) {
    fields.problems.value.interval_value = 'Введите число.'
  } else if (seconds < 1) {
    fields.problems.value.interval_value = 'Интервал должен быть не меньше одной секунды.'
  } else if (seconds > MAX_INTERVAL_SECONDS) {
    fields.problems.value.interval_value = 'Интервал должен быть не больше 14 дней.'
  }
  const start = draft.value.start_time.trim()
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start)) {
    fields.problems.value.start_time = 'Введите время в формате ЧЧ:ММ.'
  }
  const method = fields.require_integer('method', 'Способ измерения')

  const body: CycleSequenceWrite = {
    name,
    period_seconds: convert_seconds_to_period(seconds),
    start_time: start,
    enabled: fields.require_integer('enabled', 'Состояние'),
    continuously: fields.require_integer('continuously', 'Повторять'),
    method,
  }

  if (props.stations) {
    const setup_id = Number(draft.value.setup_id)
    if (!props.stations.some((station) => station.id === setup_id)) {
      fields.problems.value.setup_id = 'Выберите включённую ориентированную станцию.'
    } else {
      body.setup_id = setup_id
    }
  }

  return fields.is_valid() ? body : null
}

async function confirm(): Promise<void> {
  failure.value = ''
  const body = _build_payload()
  if (body === null) {
    return
  }

  is_saving.value = true
  try {
    const before = new Set(props.members.map((group) => group.id))
    const after = new Set(subscribed.value)
    const add = [...after].filter((record_id) => !before.has(record_id))
    const remove = [...before].filter((record_id) => !after.has(record_id))
    const _build_payload = { ...body, ...(add.length ? { add_ids: add } : {}), ...(remove.length ? { remove_ids: remove } : {}) }
    const sequence = props.sequence === null
      ? await api.create_cycle_sequence(_build_payload)
      : await api.update_cycle_sequence(props.sequence.id, _build_payload)
    emit('saved', sequence)
  } catch (cause) {
    failure.value =
      cause instanceof ApiError ? cause.message : 'Нет связи с системой. Повторите попытку.'
  } finally {
    is_saving.value = false
  }
}
</script>

<template>
  <EditorPanel
    :title="is_creating ? 'Новое расписание' : sequence!.name"
    :failure="failure"
    :is_saving="is_saving"
    @confirm="confirm"
    @cancel="emit('cancelled')"
  >
    <label class="wide">
      <span class="field-label">Название</span>
      <input v-model="draft.name" maxlength="45" />
      <small v-if="fields.problems.value.name" class="problem">
        {{ fields.problems.value.name }}
      </small>
    </label>

    <label class="compact">
      <span class="field-label">Интервал</span>
      <input v-model="draft.interval_value" class="numeric short-control" inputmode="decimal" />
      <small v-if="fields.problems.value.interval_value" class="problem">
        {{ fields.problems.value.interval_value }}
      </small>
    </label>
    <label class="compact">
      <span class="field-label">Единица времени</span>
      <select v-model="draft.interval_unit">
        <option v-for="[value, label] in INTERVAL_UNITS" :key="value" :value="value">
          {{ label }}
        </option>
      </select>
    </label>

    <label class="wide">
      <span class="field-label">Способ измерения</span>
      <select v-model="draft.method">
        <option value="">Выберите способ измерения</option>
        <option v-for="method in methods" :key="method.id" :value="String(method.id)">
          {{ format_method_label(method.name) }}
        </option>
      </select>
      <small v-if="fields.problems.value.method" class="problem">
        {{ fields.problems.value.method }}
      </small>
    </label>

    <label class="compact">
      <span class="field-label">Время старта</span>
      <ScheduleDateInput v-model="draft.start_time" is_time_only />
      <small v-if="fields.problems.value.start_time" class="problem">{{ fields.problems.value.start_time }}</small>
    </label>

    <label class="compact">
      <span class="field-label">Состояние</span>
      <select v-model="draft.enabled">
        <option value="1">Включено</option>
        <option value="0">Выключено</option>
      </select>
    </label>
    <label class="compact">
      <span class="field-label">Повторять</span>
      <select v-model="draft.continuously">
        <option value="1">Да</option>
        <option value="0">Нет</option>
      </select>
    </label>

    <label v-if="stations" class="wide">
      <span class="field-label">Станция</span>
      <select v-model="draft.setup_id">
        <option value="">Выберите станцию</option>
        <option v-if="setup_id != null && !stations.some((station) => station.id === setup_id)" :value="String(setup_id)" disabled>
          Станция № {{ setup_id }} недоступна
        </option>
        <option v-for="station in stations" :key="station.id" :value="String(station.id)">{{ station.label }}</option>
      </select>
      <small v-if="fields.problems.value.setup_id" class="problem">{{ fields.problems.value.setup_id }}</small>
    </label>

    <div class="membership wide">
      <label>
        <span class="field-label">Доступные группы</span>
        <select v-model="available_ids" multiple size="7">
          <option v-for="group in available_groups" :key="group.id" :value="group.id">
            {{ group.name }}
          </option>
        </select>
      </label>
      <div class="membership-actions button-row">
        <button class="btn btn-primary" type="button" :disabled="available_ids.length === 0" @click="subscribe">Добавить</button>
        <button class="btn" type="button" :disabled="subscribed_ids.length === 0" @click="unsubscribe">Убрать</button>
      </div>
      <label>
        <span class="field-label">Группы в обходе</span>
        <select v-model="subscribed_ids" multiple size="7">
          <option v-for="group in subscribed_groups" :key="group.id" :value="group.id">
            {{ group.name }}
          </option>
        </select>
      </label>
    </div>

  </EditorPanel>
</template>

<style scoped>
.membership { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: center; }
.membership select { width: 100%; }
.membership-actions { display: flex; flex-direction: column; gap: 8px; padding-top: 20px; }
@media (max-width: 820px) { .membership { grid-template-columns: 1fr; }.membership-actions { padding-top: 0; } }
</style>
