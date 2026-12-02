<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { api } from '@/api/client'
import type { Connection, CycleSequence, Group, Method, SchedulerState, SequenceSchedule, TpsStation } from '@/api/types'
import PageHeader from '@/components/page_header.vue'
import SequenceEditor from '@/components/sequence_editor.vue'
import StatusPill from '@/components/status_pill.vue'
import { use_resource } from '@/composables/use_resource'
import { use_session_selection } from '@/composables/use_session_selection'
import { format_period } from '@/domain/interval'
import { format_cycle_date, format_method_label } from '@/domain/operator_text'

const search = ref('')
const page = ref(0)
const page_size = 20
const schedule_list = ref<HTMLElement | null>(null)

function collapse_all(): void {
  schedule_list.value?.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((item) => { item.open = false })
}

const selected_id = use_session_selection<number | null>('sequence', null)
const is_creating = ref(false)
const saved = ref('')
let scheduler_timer: ReturnType<typeof setInterval> | undefined

const sequences = use_resource(
  () => api.cycle_sequences({
    skip: page.value * page_size,
    limit: page_size + 1,
    order_by: 'name',
    search: search.value.trim() || undefined,
  }),
  [] as CycleSequence[],
)
const has_next_page = computed(() => sequences.data.value.length > page_size)
watch(search, () => { page.value = 0 }, { flush: 'sync' })
watch([search, page], () => void sequences.reload())
const methods = use_resource(() => api.methods({ limit: 100 }), [] as Method[])
const groups = use_resource(() => api.groups({ limit: 1000, order_by: 'name' }), [] as Group[])
// Automatic runs as the backend scheduler sees them.
const schedule = use_resource(() => api.scheduler(), [] as SequenceSchedule[])
const automation = use_resource(() => api.scheduler_state(), null as SchedulerState | null)
const schedule_by_id = computed(() => new Map(schedule.data.value.map((row) => [row.sequence_id, row])))
const connections = use_resource(() => api.connections({ limit: 1000 }), [] as Connection[])
const stations = use_resource(() => api.tps_stations(), [] as TpsStation[])
const station_options = computed(() => {
  const enabled = new Map(connections.data.value.filter((connection) => connection.enabled)
    .map((connection) => [connection.id, connection.name]))
  const options = stations.data.value.filter((station) => station.zerodir !== null && enabled.has(station.connection))
    .map((station) => ({ id: station.id, label: `${station.setup_pnt.name} · ${enabled.get(station.connection)}` }))
  const binding = schedule_by_id.value.get(selected_id.value ?? 0)
  if (binding?.setup_id && binding.station_label && !options.some((station) => station.id === binding.setup_id)) {
    options.push({ id: binding.setup_id, label: binding.station_label })
  }
  return options
})
const sequence_groups = ref(new Map<number, Group[]>())
const is_loading_members = ref(new Set<number>())
const member_errors = ref(new Map<number, string>())

async function load_members(record_id: number): Promise<void> {
  if (sequence_groups.value.has(record_id) || is_loading_members.value.has(record_id)) return
  is_loading_members.value.add(record_id)
  member_errors.value.delete(record_id)
  try {
    sequence_groups.value.set(record_id, await api.cycle_sequence_groups(record_id))
  } catch {
    member_errors.value.set(record_id, 'Не удалось загрузить группы расписания.')
  } finally {
    is_loading_members.value.delete(record_id)
  }
}

const method_names = computed(() => new Map(methods.data.value.map((method) => [method.id, method.name])))

const rows = computed(() =>
  sequences.data.value.slice(0, page_size).map((sequence) => {
    const binding = schedule_by_id.value.get(sequence.id)
    return {
      ...sequence,
      station_label: binding?.station_label
        ?? (binding?.setup_id ? 'Станция недоступна' : 'Назначьте станцию'),
      group_names: sequence_groups.value.get(sequence.id)?.map((group) => group.name).join(', '),
      start_time: sequence.start_datetime.slice(11, 16),
      method_label: format_method_label(method_names.value.get(sequence.method)),
      interval_label: format_period(sequence.period_seconds),
      enabled_label: sequence.enabled ? 'enabled' : 'disabled',
      run_failed: binding?.run_failed,
      last_run: last_run_label(binding),
      next_run: format_cycle_date(binding?.next_run),
    }
  }),
)

function last_run_label(row: SequenceSchedule | undefined): string {
  if (!row?.last_run) return '—'
  return row.last_run_is_estimate ? `≈ ${format_cycle_date(row.last_run)}` : format_cycle_date(row.last_run)
}

const scheduler_ids = computed(() => {
  const state = automation.data.value
  if (!state || !sequences.has_loaded.value) return ''
  return [...new Set([state.active_sequence_id, ...state.queued_sequence_ids])]
    .filter((record_id) => record_id !== null && !sequences.data.value.some((row) => row.id === record_id))
    .join(',')
})
const scheduler_names = use_resource(async () => {
  if (!scheduler_ids.value) return new Map<number, string>()
  const entries = await Promise.all(scheduler_ids.value.split(',').map(async (value) => {
    const record_id = Number(value)
    const sequence = await api.cycle_sequence(record_id).catch(() => null)
    return [record_id, sequence?.name ?? `#${record_id}`] as const
  }))
  return new Map(entries)
}, new Map<number, string>())
watch(scheduler_ids, () => void scheduler_names.reload())

function get_sequence_name(record_id: number): string {
  return sequences.data.value.find((sequence) => sequence.id === record_id)?.name
    ?? scheduler_names.data.value.get(record_id) ?? `#${record_id}`
}

const selected = ref<CycleSequence | null>(null)

const editing = computed(() => is_creating.value || (selected.value !== null && sequence_groups.value.has(selected.value.id)))
const members = computed(() =>
  selected_id.value === null ? [] : sequence_groups.value.get(selected_id.value) ?? [],
)

/** A sequence must name a method, so the button waits until one exists. */
const can_add = computed(() => methods.data.value.length > 0)

function select(sequence: CycleSequence): void {
  is_creating.value = false
  saved.value = ''
  selected_id.value = sequence.id
  selected.value = sequence
  void load_members(sequence.id)
}

function start_creating(): void {
  close_editor()
  saved.value = ''
  is_creating.value = true
}

function close_editor(): void {
  is_creating.value = false
  selected_id.value = null
  selected.value = null
}

async function reload_scheduler(): Promise<void> {
  if (automation.is_loading.value || schedule.is_loading.value) return
  await Promise.all([automation.reload(), schedule.reload()])
}

async function handle_sequence_saved(sequence: CycleSequence): Promise<void> {
  await reload_all()
  close_editor()
  sequence_groups.value.delete(sequence.id)
  void load_members(sequence.id)
  saved.value = `Расписание «${sequence.name}» сохранено. Интервал: ${format_period(sequence.period_seconds)}`
}

async function reload_all(): Promise<void> {
  await Promise.all([sequences.reload(), methods.reload(), groups.reload(), connections.reload(), stations.reload(), reload_scheduler()])
  const record_id = selected_id.value
  if (record_id === null) return
  void load_members(record_id)
  const sequence = sequences.data.value.find((row) => row.id === record_id)
    ?? await api.cycle_sequence(record_id).catch(() => null)
  if (selected_id.value === record_id) selected.value = sequence
}

onMounted(() => {
  scheduler_timer = setInterval(() => void reload_scheduler(), 5000)
  void reload_all()
})
onBeforeUnmount(() => clearInterval(scheduler_timer))
</script>

<template>
  <section>
    <PageHeader
      title="Расписание"
    >
      <template #actions>
        <button
          class="btn btn-primary"
          :disabled="!can_add"
          :title="can_add ? undefined : 'Нет доступных способов измерения'"
          @click="start_creating()"
        >
          Новое расписание
        </button>
        <button class="btn" :disabled="sequences.is_loading.value" @click="reload_all()">
          Обновить
        </button>
      </template>
    </PageHeader>

    <div v-if="automation.data.value || automation.error.value || schedule.error.value" class="panel automation">
      <dl v-if="automation.data.value" class="automation-details">
        <div><dt>Следующий запуск</dt><dd>{{ format_cycle_date(automation.data.value.next_run) }}</dd></div>
        <div><dt>Выполняется</dt><dd>{{ automation.data.value.active_sequence_id === null ? '—' : get_sequence_name(automation.data.value.active_sequence_id) }}</dd></div>
        <div><dt>В очереди</dt><dd>{{ automation.data.value.queued_sequence_ids.map(get_sequence_name).join(', ') || '—' }}</dd></div>
      </dl>
      <RouterLink v-if="automation.data.value?.active_sequence_id != null" to="/measure">Перейти к текущему обходу</RouterLink>
      <p v-if="automation.error.value || schedule.error.value" class="notice notice-error">
        {{ automation.error.value || schedule.error.value }}
      </p>
    </div>

    <p v-if="sequences.error.value" class="notice notice-error">
      {{ sequences.error.value }}
    </p>
    <p v-else-if="saved" class="notice">{{ saved }}</p>
    <p v-else-if="!can_add" class="notice">
      Нельзя создать расписание. Сначала нужно настроить способ измерения.
    </p>

    <div class="layout">
      <div class="schedule-list" ref="schedule_list">
        <div class="button-row list-tools">
          <input v-model="search" type="search" aria-label="Поиск расписаний" placeholder="Поиск расписаний" />
          <button class="btn" @click="collapse_all">Свернуть все</button>
        </div>
        <p v-if="sequences.is_loading.value" class="notice">Загружаем расписания…</p>
        <p v-else-if="!sequences.error.value && !rows.length" class="notice">Расписания не найдены</p>
        <details v-for="row in sequences.is_loading.value || sequences.error.value ? [] : rows" :key="row.id" class="panel schedule-row"
                 @toggle="($event.target as HTMLDetailsElement).open && load_members(row.id)">
          <summary>
            <strong>{{ row.name }}</strong>
            <time class="numeric">{{ row.start_time }}</time>
            <StatusPill :label="row.enabled_label" />
          </summary>
          <div class="schedule-detail">
            <dl class="form-grid">
              <div><dt>Станция</dt><dd>{{ row.station_label }}</dd></div>
              <div><dt>Группы</dt><dd>{{ row.group_names || '—' }}</dd></div>
              <div><dt>Интервал</dt><dd>{{ row.continuously ? row.interval_label : 'Один раз' }}</dd></div>
              <div><dt>Метод</dt><dd>{{ row.method_label }}</dd></div>
              <div><dt>Следующий запуск</dt><dd>{{ row.next_run }}</dd></div>
              <div><dt>Последний обход</dt><dd>{{ row.run_failed ? 'Ошибка запуска' : row.last_run }}</dd></div>
            </dl>
            <p v-if="member_errors.has(row.id)" class="notice notice-error">{{ member_errors.get(row.id) }}</p>
            <button class="btn" :disabled="is_loading_members.has(row.id)" @click="select(row)">Редактировать</button>
          </div>
        </details>
        <div v-if="page > 0 || has_next_page" class="button-row actions">
          <button class="btn" :disabled="page === 0 || sequences.is_loading.value" @click="page--">Назад</button>
          <span>Страница {{ page + 1 }}</span>
          <button class="btn" :disabled="!has_next_page || sequences.is_loading.value || !!sequences.error.value" @click="page++">Далее</button>
        </div>
      </div>

      <SequenceEditor
        v-if="editing"
        :sequence="selected"
        :methods="methods.data.value"
        :stations="station_options"
        :setup_id="schedule_by_id.get(selected_id ?? 0)?.setup_id"
        :groups="groups.data.value"
        :members="members"
        @saved="handle_sequence_saved"
        @cancelled="close_editor"
      />
    </div>
  </section>
</template>

<style scoped>
.automation { margin-bottom: 14px; padding: 12px 16px; }
.automation-details { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; }
.automation-details { margin: 0; }
.automation-details dt { color: var(--text-secondary); font-size: 12px; }
.automation-details dd { margin: 3px 0 0; }

.schedule-list { min-width: 0; }
.list-tools { margin-bottom: 10px; }
.list-tools input { flex: 1 1 180px; }
.schedule-row + .schedule-row { margin-top: 6px; }
.schedule-row summary { padding: 8px 12px; }
.schedule-row summary strong { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.schedule-row summary time { flex: none; }
.schedule-row summary::after { margin-inline-start: 0; }
.schedule-detail { padding: 0 12px 12px; overflow-wrap: anywhere; }
.schedule-detail dl { margin: 0 0 12px; }
.schedule-detail dt { color: var(--text-secondary); font-size: 12px; }
.schedule-detail dd { margin: 2px 0 0; }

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
    grid-template-columns: minmax(0, 1fr) 320px;
  }
}

@media (max-width: 820px) {
  .layout {
    grid-template-columns: 1fr;
  }
}
</style>
