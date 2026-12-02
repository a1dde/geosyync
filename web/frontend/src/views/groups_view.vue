<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { api } from '@/api/client'
import type { Group, Point } from '@/api/types'

import DataTable, { type Column } from '@/components/data_table.vue'
import GroupEditor from '@/components/group_editor.vue'
import PageHeader from '@/components/page_header.vue'
import { use_resource } from '@/composables/use_resource'
import { use_session_selection } from '@/composables/use_session_selection'

const group_columns: Column[] = [
  { key: 'name', label: 'Группа', card: 'title' },
  { key: 'member_count', label: 'Пункты', numeric: true, precision: 0 },
]

const selected_group = use_session_selection<number | null>('group', null)
const is_creating = ref(false)
const saved = ref('')

const groups = use_resource(
  () => api.groups({ limit: 200, order_by: 'name' }),
  [] as Group[],
)
const points = use_resource(() => api.points({ limit: 1000 }), [] as Point[])
const group_points = use_resource(async () => {
  const entries = await Promise.all(groups.data.value.map(async (group) => {
    try {
      return [group.id, await api.group_points(group.id)] as const
    } catch {
      return [group.id, undefined] as const
    }
  }))
  return new Map(entries)
}, new Map<number, Point[] | undefined>())

const rows = computed(() =>
  groups.data.value.map((group) => ({
    ...group,
    member_count: group_points.data.value.get(group.id)?.length,
  })),
)

const selected = computed(
  () => groups.data.value.find((group) => group.id === selected_group.value) ?? null,
)

const members = computed(() => selected.value ? group_points.data.value.get(selected.value.id) : undefined)
const is_loading = computed(() =>
  groups.is_loading.value || points.is_loading.value || group_points.is_loading.value,
)
const can_edit = computed(() =>
  !is_loading.value && points.has_loaded.value && !points.error.value
  && (is_creating.value || members.value !== undefined),
)

function select(row: Record<string, unknown>): void {
  is_creating.value = false
  saved.value = ''
  const record_id = Number(row.id)
  selected_group.value = selected_group.value === record_id ? null : record_id
}

function start_creating(): void {
  selected_group.value = null
  saved.value = ''
  is_creating.value = true
}

function close_editor(): void {
  is_creating.value = false
  selected_group.value = null
}

async function handle_group_saved(group: Group): Promise<void> {
  await reload_all()
  is_creating.value = false
  selected_group.value = group.id
  saved.value = `Группа «${group.name}» сохранена`
}

async function reload_all(): Promise<void> {
  await Promise.all([groups.reload().then(group_points.reload), points.reload()])
}

onMounted(() => {
  void reload_all()
})
</script>

<template>
  <section>
    <PageHeader title="Группы">
      <template #actions>
        <button class="btn btn-primary" @click="start_creating()">Новая группа</button>
        <button class="btn" :disabled="is_loading" @click="reload_all()">
          Обновить
        </button>
      </template>
    </PageHeader>

    <p v-if="groups.error.value" class="notice notice-error">{{ groups.error.value }}</p>
    <p v-else-if="points.error.value" class="notice notice-error">{{ points.error.value }}</p>
    <p v-else-if="selected && !is_loading && members === undefined" class="notice notice-error" role="alert">
      Не удалось загрузить состав группы. Нажмите «Обновить», чтобы повторить попытку.
    </p>
    <p v-else-if="saved" class="notice">{{ saved }}</p>

    <div class="layout">
      <DataTable
        :columns="group_columns"
        :rows="rows"
        row_key="id"
        :selected_key="selected_group"
        empty_message="Групп пока нет"
        @select="select"
      />

      <GroupEditor
        v-if="can_edit"
        :group="selected"
        :points="points.data.value"
        :members="members"
        @saved="handle_group_saved"
        @cancelled="close_editor"
      />

    </div>
  </section>
</template>

<style scoped>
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
    grid-template-columns: minmax(0, 1fr) 300px;
  }
}
</style>
