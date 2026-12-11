<script setup lang="ts">
import JsonTreeViewer from '@/components/json_tree_viewer.vue'
import SystemInfoPanel from '@/components/system_info_panel.vue'
import { computed } from 'vue'
import { is_system_info_payload } from '@/domain/system_info'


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


const is_system_info = computed(() => is_system_info_payload(props.result))
const is_console = computed(() => props.console_output || typeof props.result === 'string')
const console_text = computed(() => typeof props.result === 'string' ? props.result : format_value(props.result))
</script>

<template>
  <section class="panel station-result" aria-live="polite">
    <h2>{{ title }}</h2>
    <SystemInfoPanel v-if="is_system_info" :value="result" />
    <pre v-else-if="is_console" class="console-output">{{ console_text }}</pre>
    <JsonTreeViewer v-else :value="result" />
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
