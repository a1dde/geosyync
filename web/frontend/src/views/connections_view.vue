<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'

import { api } from '@/api/client'
import type { Connection, Sensor } from '@/api/types'
import ConnectionEditor from '@/components/connection_editor.vue'
import DataTable, { type Column } from '@/components/data_table.vue'
import StatusPill from '@/components/status_pill.vue'
import { use_resource } from '@/composables/use_resource'
import { use_session_selection } from '@/composables/use_session_selection'
import { format_connection_label } from '@/domain/operator_text'

const props = defineProps<{ record_id?: number | null; assigned: number[] }>()
const columns: Column[] = [
  { key: 'name', label: 'Название', card: 'title' }, { key: 'link_mode', label: 'Способ подключения' },
  { key: 'endpoint', label: 'Порт или адрес' },
  { key: 'enabled', label: 'Состояние' },
]
const connections = use_resource(() => api.connections({ limit: 1000, order_by: 'name' }), [] as Connection[])
const sensors = use_resource(() => api.sensors({ limit: 1000 }), [] as Sensor[])
const rows = computed(() => connections.data.value.filter((connection) =>
  connection.config_json?.kind !== 'sensor'
    && !sensors.data.value.some((sensor) => sensor.connection === connection.id)
    && !props.assigned.includes(connection.id),
).map((connection) => ({
  ...connection,
  endpoint: connection.tcp_host
    ? [connection.tcp_host, connection.tcp_port].filter(Boolean).join(':')
    : [connection.serial_port, connection.baud ? `${connection.baud} бод` : null].filter(Boolean).join(' · '),
})))
const selected_id = use_session_selection<number | null>('connection', null)
const selected = computed(() => rows.value.find((item) => item.id === selected_id.value) ?? null)

async function handle_connection_saved(connection: Connection) {
  await connections.reload()
  selected_id.value = connection.id
}
function select(connection: Record<string, unknown>) {
  const record_id = Number(connection.id)
  selected_id.value = selected_id.value === record_id ? null : record_id
}
watch(() => props.record_id, (record_id) => {
  if (record_id == null) return
  selected_id.value = record_id
}, { immediate: true })

function reload(): void {
  void connections.reload()
  void sensors.reload()
}
onMounted(reload)
</script>

<template>
  <details v-if="rows.length" class="unassigned-connections" :open="selected !== null">
    <summary>Свободные подключения</summary>
    <div class="connection-heading button-row">
      <button class="btn" @click="reload">Обновить</button>
    </div>
    <p v-if="connections.error.value" class="notice notice-error">{{ connections.error.value }}</p>
    <div class="layout">
      <DataTable :columns="columns" :rows="rows" row_key="id" :selected_key="selected_id" empty_message="Подключений пока нет" @select="select">
        <template #cell-name="{ value }"><span class="connection-name">{{ value }}</span></template>
        <template #cell-link_mode="{ value }">{{ format_connection_label(String(value)) }}</template>
        <template #cell-enabled="{ value }"><StatusPill :label="value ? 'enabled' : 'disabled'" /></template>
      </DataTable>
      <ConnectionEditor kind="tps" v-if="selected" :connection="selected" @saved="handle_connection_saved" @cancelled="selected_id = null" />
    </div>
  </details>
</template>

<style scoped>
.connection-heading { margin: 8px 0; }
.unassigned-connections { margin-top: 16px; }
.unassigned-connections summary { cursor: pointer; }
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

@media (min-width: 1025px) {
  .connection-name {
    display: block;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .connection-name { max-inline-size: 26ch; }

  .layout:has(> aside) {
    grid-template-columns: minmax(0, 1fr) 320px;
  }
}
</style>
