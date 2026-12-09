<script setup lang="ts">
import { computed } from 'vue'

import DataTable, { type Column } from '@/components/data_table.vue'

const props = defineProps<{
  title: string
  result: unknown
  console_output?: boolean
}>()

function format_value(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value, null, 2)
}

const is_console = computed(() => props.console_output || typeof props.result === 'string')
const console_text = computed(() => typeof props.result === 'string'
  ? props.result
  : format_value(props.result))

const rows = computed<Record<string, unknown>[]>(() => {
  if (Array.isArray(props.result)) {
    if (props.result.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item))) {
      return props.result.map((item, index) => ({
        ...Object.fromEntries(Object.entries(item as Record<string, unknown>)
          .map(([key, value]) => [key, format_value(value)])),
        row_id: index,
      }))
    }
    return props.result.map((value, index) => ({ row_id: index, value: format_value(value) }))
  }
  if (typeof props.result === 'object' && props.result !== null) {
    return Object.entries(props.result as Record<string, unknown>).map(([key, value]) => ({
      row_id: key,
      key,
      value: format_value(value),
    }))
  }
  return [{ row_id: 'value', key: 'Результат', value: format_value(props.result) }]
})

const columns = computed<Column[]>(() => {
  if (Array.isArray(props.result)
    && props.result.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item))) {
    const keys = [...new Set(props.result.flatMap((item) => Object.keys(item as Record<string, unknown>)))].slice(0, 8)
    if (!keys.length) return [{ key: 'value', label: 'Значение' }]
    return keys.map((key) => key === keys[0]
      ? { key, label: key, card: 'title' as const }
      : { key, label: key })
  }
  return [
    { key: 'key', label: 'Поле', card: 'title' },
    { key: 'value', label: 'Значение' },
  ]
})
</script>

<template>
  <section class="panel station-result" aria-live="polite">
    <h2>{{ title }}</h2>
    <pre v-if="is_console" class="console-output">{{ console_text }}</pre>
    <DataTable
      v-else
      :columns="columns"
      :rows="rows"
      row_key="row_id"
      empty_message="Ответ не содержит записей"
    />
  </section>
</template>

<style scoped>
.station-result h2 { margin-bottom: 10px; }
.console-output {
  max-height: 360px;
  overflow: auto;
  padding: 12px;
  border-radius: var(--radius);
  background: #111827;
  color: #e5e7eb;
  font: 12px/1.5 var(--font-mono, monospace);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
