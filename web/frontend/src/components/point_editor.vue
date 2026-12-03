<script setup lang="ts">
/**
 * Creates one point or edits an existing one. Both use the same fields, so a
 * unit or a default cannot drift between the two forms.
 *
 * Sigmas are shown and typed in millimetres while the database stores metres.
 * An empty sigma means unknown accuracy and stays empty; zero would claim
 * perfect accuracy instead.
 */
import { computed, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import type {
  MeasurementCycle,
  Point,
  PointPatch,
  PointStatus,
  PointWrite,
} from '@/api/types'
import { format_cycle_date, format_status_label } from '@/domain/operator_text'
import EditorPanel from '@/components/editor_panel.vue'
import { use_draft_fields } from '@/composables/use_draft_fields'

const props = defineProps<{
  /** The point being edited, or null to create a new one. */
  point: Point | null
  statuses: PointStatus[]
  cycles: MeasurementCycle[]
  points?: Point[]
}>()

const emit = defineEmits<{ saved: [point: Point]; cancelled: [] }>()

const MM_PER_M = 1000

function number(value: number | null | undefined, digits: number): string {
  return value === null || value === undefined ? '' : value.toFixed(digits)
}

function _build_draft(point: Point | null): Record<string, string> {
  if (point === null) {
    return {
      prefix: '',
      base_name: '',
      postfix: '',
      init_northing: '',
      init_easting: '',
      init_height: '',
      m_in: '',
      m_ie: '',
      m_iH: '',
      reflector_const: '0',
      hv: '0',
      create_cycle: '',
      decrease_cycle: '',
      status: '',
      reclaimed_to: '',
    }
  }
  return {
    prefix: point.prefix ?? '',
    base_name: String(point.base_name),
    postfix: point.postfix ?? '',
    init_northing: number(point.init_northing, 3),
    init_easting: number(point.init_easting, 3),
    init_height: number(point.init_height, 3),
    m_in: number(point.m_in === null ? null : point.m_in * MM_PER_M, 1),
    m_ie: number(point.m_ie === null ? null : point.m_ie * MM_PER_M, 1),
    m_iH: number(point.m_iH === null ? null : point.m_iH * MM_PER_M, 1),
    reflector_const: number(point.reflector_const, 4),
    hv: number(point.hv, 3),
    create_cycle: String(point.create_cycle),
    decrease_cycle: point.decrease_cycle === null ? '' : String(point.decrease_cycle),
    status: String(point.status),
    reclaimed_to: point.reclaimed_to === null ? '' : String(point.reclaimed_to),
  }
}

const draft = ref(_build_draft(props.point))
const fields = use_draft_fields(draft)
const failure = ref('')
const is_saving = ref(false)
const panel = ref<InstanceType<typeof EditorPanel> | null>(null)
const saved_draft = ref(JSON.stringify(draft.value))
const is_dirty = computed(() => JSON.stringify(draft.value) !== saved_draft.value)
defineExpose({ can_discard: () => panel.value?.can_discard() ?? true })

const is_creating = computed(() => props.point === null)

watch(
  () => props.point?.id ?? null,
  () => {
    draft.value = _build_draft(props.point)
    saved_draft.value = JSON.stringify(draft.value)
    fields.clear()
    failure.value = ''
  },
)

function _build_payload(): PointWrite | null {
  fields.clear()

  const body: PointWrite = {
    base_name: fields.require_integer('base_name', 'Номер пункта'),
    prefix: fields.optional_text('prefix'),
    postfix: fields.optional_text('postfix'),
    init_northing: fields.require_number('init_northing', 'Север'),
    init_easting: fields.require_number('init_easting', 'Восток'),
    init_height: fields.require_number('init_height', 'Высота'),
    m_in: fields.optional_number('m_in', 'mN', MM_PER_M),
    m_ie: fields.optional_number('m_ie', 'mE', MM_PER_M),
    m_iH: fields.optional_number('m_iH', 'mH', MM_PER_M),
    reflector_const: fields.require_number('reflector_const', 'Постоянная призмы, м'),
    hv: fields.require_number('hv', 'Высота призмы'),
    create_cycle: fields.require_integer('create_cycle', 'Цикл создания'),
    status: fields.require_integer('status', 'Состояние'),
    reclaimed_to: fields.optional_integer('reclaimed_to', 'Пункт-замена'),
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
    if (props.point === null) {
      const point = await api.create_point(body)
      saved_draft.value = JSON.stringify(draft.value)
      emit('saved', point)
    } else {
      const patch: PointPatch = {
        ...body,
        decrease_cycle: fields.optional_integer('decrease_cycle', 'Цикл вывода из работы'),
      }
      const point = await api.update_point(props.point.id, patch)
      saved_draft.value = JSON.stringify(draft.value)
      emit('saved', point)
    }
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
    ref="panel"
    :is_dirty="is_dirty"
    :title="is_creating ? 'Новый пункт' : point!.name"
    :failure="failure"
    :is_saving="is_saving"
    :columns="3"
    @confirm="confirm"
    @cancel="emit('cancelled')"
  >
    <slot name="coordinates" />
    <label>
      <span class="field-label">Начало имени</span>
      <input v-model="draft.prefix" maxlength="10" />
    </label>
    <label>
      <span class="field-label">Номер пункта</span>
      <input v-model="draft.base_name" inputmode="numeric" />
      <small v-if="fields.problems.value.base_name" class="problem">
        {{ fields.problems.value.base_name }}
      </small>
    </label>
    <label>
      <span class="field-label">Окончание имени</span>
      <input v-model="draft.postfix" maxlength="10" />
    </label>

    <label>
      <span class="field-label">N₀, м</span>
      <input v-model="draft.init_northing" class="numeric" inputmode="decimal" />
      <small v-if="fields.problems.value.init_northing" class="problem">
        {{ fields.problems.value.init_northing }}
      </small>
    </label>
    <label>
      <span class="field-label">E₀, м</span>
      <input v-model="draft.init_easting" class="numeric" inputmode="decimal" />
      <small v-if="fields.problems.value.init_easting" class="problem">
        {{ fields.problems.value.init_easting }}
      </small>
    </label>
    <label>
      <span class="field-label">H₀, м</span>
      <input v-model="draft.init_height" class="numeric" inputmode="decimal" />
      <small v-if="fields.problems.value.init_height" class="problem">
        {{ fields.problems.value.init_height }}
      </small>
    </label>

    <label>
      <span class="field-label">σN, мм</span>
      <input v-model="draft.m_in" class="numeric" inputmode="decimal" />
      <small v-if="fields.problems.value.m_in" class="problem">
        {{ fields.problems.value.m_in }}
      </small>
    </label>
    <label>
      <span class="field-label">σE, мм</span>
      <input v-model="draft.m_ie" class="numeric" inputmode="decimal" />
      <small v-if="fields.problems.value.m_ie" class="problem">
        {{ fields.problems.value.m_ie }}
      </small>
    </label>
    <label>
      <span class="field-label">σH, мм</span>
      <input v-model="draft.m_iH" class="numeric" inputmode="decimal" />
      <small v-if="fields.problems.value.m_iH" class="problem">
        {{ fields.problems.value.m_iH }}
      </small>
    </label>

    <label>
      <span class="field-label">h призмы, м</span>
      <input v-model="draft.hv" class="numeric" inputmode="decimal" />
      <small v-if="fields.problems.value.hv" class="problem">
        {{ fields.problems.value.hv }}
      </small>
    </label>
    <label>
      <span class="field-label">Постоянная призмы, м</span>
      <input v-model="draft.reflector_const" class="numeric" inputmode="decimal" />
      <small v-if="fields.problems.value.reflector_const" class="problem">
        {{ fields.problems.value.reflector_const }}
      </small>
    </label>
    <label>
      <span class="field-label">Пункт-замена</span>
      <select v-model="draft.reclaimed_to">
        <option value="">Без замены</option>
        <option v-if="point?.reclaimed_to != null && !points?.some((item) => item.id === point?.reclaimed_to)" :value="String(point.reclaimed_to)">Текущая замена</option>
        <option v-for="item in points?.filter((item) => item.id !== point?.id) ?? []" :key="item.id" :value="String(item.id)">{{ item.name }}</option>
      </select>
      <small v-if="fields.problems.value.reclaimed_to" class="problem">
        {{ fields.problems.value.reclaimed_to }}
      </small>
    </label>

    <label class="wide">
      <span class="field-label">Цикл создания</span>
      <select v-model="draft.create_cycle">
        <option value="">Выберите цикл</option>
        <option v-for="cycle in cycles" :key="cycle.id" :value="String(cycle.id)">
          {{ format_cycle_date(cycle.date) }} · Цикл № {{ cycle.id }}
        </option>
      </select>
      <small v-if="fields.problems.value.create_cycle" class="problem">
        {{ fields.problems.value.create_cycle }}
      </small>
    </label>
    <label v-if="!is_creating" class="wide">
      <span class="field-label">Цикл вывода из работы</span>
      <select v-model="draft.decrease_cycle">
        <option value="">В работе</option>
        <option v-for="cycle in cycles" :key="cycle.id" :value="String(cycle.id)">
          {{ format_cycle_date(cycle.date) }} · Цикл № {{ cycle.id }}
        </option>
      </select>
    </label>
    <label class="wide">
      <span class="field-label">Состояние</span>
      <select v-model="draft.status">
        <option value="">Выберите состояние</option>
        <option v-for="status in statuses" :key="status.id" :value="String(status.id)">
          {{ format_status_label(status.name) }}
        </option>
      </select>
      <small v-if="fields.problems.value.status" class="problem">
        {{ fields.problems.value.status }}
      </small>
    </label>

    <template v-if="$slots.tools" #tools>
      <slot name="tools" />
    </template>
  </EditorPanel>
</template>
