<script setup lang="ts">
import { computed } from 'vue'

defineOptions({ name: 'JsonTree' })

const props = withDefaults(defineProps<{
  value: unknown
  label?: string
  depth?: number
}>(), { depth: 0 })

const is_branch = computed(() => props.value !== null && typeof props.value === 'object')
const entries = computed(() => Array.isArray(props.value)
  ? props.value.map((value, index) => [String(index), value] as const)
  : props.value && typeof props.value === 'object'
    ? Object.entries(props.value as Record<string, unknown>)
    : [])
const branch_summary = computed(() => Array.isArray(props.value)
  ? `${entries.value.length} ${entries.value.length === 1 ? 'элемент' : 'элементов'}`
  : `${entries.value.length} ${entries.value.length === 1 ? 'поле' : 'полей'}`)

function primitive(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  if (typeof value === 'undefined') return '—'
  return String(value)
}
function value_type(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}
</script>

<template>
  <details v-if="is_branch" class="json-branch" :class="{ 'json-root': depth === 0 }" :open="depth === 0">
    <summary>
      <span v-if="label" class="json-key">{{ label }}</span>
      <span class="json-kind">{{ Array.isArray(value) ? 'Массив' : 'Объект' }}</span>
      <span class="json-count">{{ branch_summary }}</span>
    </summary>
    <div v-if="entries.length" class="json-children">
      <JsonTree v-for="[key, child] in entries" :key="key" :label="key" :value="child" :depth="depth + 1" />
    </div>
    <div v-else class="json-empty">Пусто</div>
  </details>
  <div v-else class="json-leaf">
    <span v-if="label" class="json-key">{{ label }}</span>
    <span class="json-value" :class="`type-${value_type(value)}`">{{ primitive(value) }}</span>
  </div>
</template>

<style scoped>
.json-branch { min-width: 0; }
.json-branch > summary { display:flex; align-items:center; gap:8px; min-height:34px; padding:6px 9px; border:1px solid var(--border); border-radius:8px; background:var(--surface-alt); cursor:pointer; list-style:none; }
.json-branch > summary::-webkit-details-marker { display:none; }
.json-branch > summary::before { content:'▸'; color:var(--text-secondary); transition:transform .15s ease; }
.json-branch[open] > summary::before { transform:rotate(90deg); }
.json-key { min-width:0; overflow-wrap:anywhere; font-weight:600; }
.json-kind,.json-count { color:var(--text-secondary); font-size:11px; }
.json-count { margin-left:auto; white-space:nowrap; }
.json-children { display:grid; gap:5px; margin:6px 0 6px 14px; padding-left:10px; border-left:1px solid var(--border); }
.json-leaf { display:grid; grid-template-columns:minmax(110px, .8fr) minmax(0, 1.2fr); gap:10px; padding:6px 9px; border-bottom:1px solid var(--border); }
.json-leaf .json-key { font-size:12px; color:var(--text-secondary); font-weight:500; }
.json-value { min-width:0; overflow-wrap:anywhere; white-space:pre-wrap; font-size:12px; }
.type-string { color:var(--accent, #087f8c); }
.type-number { font-variant-numeric:tabular-nums; }
.type-boolean { font-weight:650; }
.type-null { color:var(--text-secondary); font-style:italic; }
.json-empty { padding:6px 12px; color:var(--text-secondary); font-size:12px; }
@media(max-width:520px) { .json-leaf { grid-template-columns:minmax(90px, .8fr) minmax(0, 1.2fr); gap:6px; padding-inline:5px; } .json-children { margin-left:7px; padding-left:7px; } }
</style>
