<script setup lang="ts">
import { computed } from 'vue'
import { format_status_label } from '@/domain/operator_text'

const props = defineProps<{ label: string }>()

const tone = computed(() => {
  const value = props.label.toLowerCase()
  if (value.includes('alarm') || value.includes('error') || value.includes('fail')) {
    return 'danger'
  }
  if (value.includes('warning')) {
    return 'warning'
  }
  if (['active', 'ok', 'completed', 'enabled', 'reachable', 'idle'].includes(value)) {
    return 'ok'
  }
  return 'neutral'
})
</script>

<template>
  <span class="pill" :class="`pill-${tone}`">{{ format_status_label(label) }}</span>
</template>

<style scoped>
.pill {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  white-space: nowrap;
}

.pill-ok {
  background: var(--success-bg);
  color: var(--success-text);
}

.pill-warning {
  background: var(--warning-bg);
  color: var(--warning-text);
}

.pill-danger {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.pill-neutral {
  background: var(--header-bg);
  color: var(--text-secondary);
}
</style>
