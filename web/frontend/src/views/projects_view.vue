<script setup lang="ts">
import { computed, onMounted } from 'vue'

import { api } from '@/api/client'
import DataTable, { type Column } from '@/components/data_table.vue'
import PageHeader from '@/components/page_header.vue'
import StatusPill from '@/components/status_pill.vue'
import { use_resource } from '@/composables/use_resource'

const columns: Column[] = [
  { key: 'name', label: 'Объект', card: 'title' },
  { key: 'state', label: 'Состояние' },
]

const projects = use_resource(() => api.projects(), [] as string[])
const current_project = use_resource(api.current_project, '')
const failure = computed(() => projects.error.value || current_project.error.value)

const rows = computed(() =>
  projects.data.value.map((name) => ({
    name,
    state: name === current_project.data.value ? 'Подключён' : '',
  })),
)

async function reload(): Promise<void> {
  await Promise.all([projects.reload(), current_project.reload()])
}

onMounted(() => {
  void reload()
})
</script>

<template>
  <section>
    <PageHeader
      title="Объекты"
    >
      <template #actions>
        <button
          class="btn"
          :disabled="projects.is_loading.value"
          @click="reload()"
        >
          Обновить
        </button>
      </template>
    </PageHeader>

    <p v-if="failure" class="notice notice-error">{{ failure }}</p>

    <section class="objects">
      <DataTable
        :columns="columns"
        :rows="rows"
        row_key="name"
        :empty_message="failure ? 'Не удалось загрузить объекты' : 'Нет доступных объектов'"
      >
        <template #cell-state="{ value }">
          <StatusPill v-if="value" :label="String(value)" />
          <span v-else class="muted">—</span>
        </template>
      </DataTable>
    </section>

  </section>
</template>

<style scoped>
.objects {
  margin-bottom: 20px;
}

.muted {
  color: var(--text-muted);
}

</style>
