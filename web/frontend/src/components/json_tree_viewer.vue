<script setup lang="ts">
import { ref } from 'vue'
import JsonTree from '@/components/json_tree.vue'

defineProps<{ value: unknown; label?: string }>()
const root = ref<HTMLElement | null>(null)
function set_all(open: boolean): void {
  root.value?.querySelectorAll<HTMLDetailsElement>('details.json-branch').forEach((node) => { node.open = open })
}
</script>

<template>
  <div class="json-viewer" ref="root">
    <div class="json-toolbar">
      <button class="btn" type="button" @click="set_all(true)">Развернуть всё</button>
      <button class="btn" type="button" @click="set_all(false)">Свернуть всё</button>
    </div>
    <JsonTree :value="value" :label="label" />
  </div>
</template>

<style scoped>
.json-viewer { display:grid; gap:6px; min-width:0; }
.json-toolbar { display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap; }
</style>
