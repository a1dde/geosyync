<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SensorDriver } from '@/api/types'

const props = defineProps<{ drivers: SensorDriver[] }>()
const model = defineModel<string>({ required: true })
const driver_list = ref<HTMLDetailsElement | null>(null)
// Spider requires site and receiver settings that the Web editor cannot supply.
const connectable_drivers = computed(() => props.drivers.filter(
  (driver) => driver.key !== 'gnss/spider_http' && driver.key !== 'datalogger/cr1000' && driver.observations.length > 0,
))
const selected = computed(() => props.drivers.find((driver) => driver.key === model.value))

function choose(key: string): void {
  model.value = key
  if (driver_list.value) {
    driver_list.value.open = false
    driver_list.value.querySelector('summary')?.focus()
  }
}
</script>

<template>
  <div class="sensor-type wide">
    <span class="field-label">Тип датчика</span>
    <details ref="driver_list">
      <summary>{{ selected?.name ?? 'Выбрать тип датчика' }}</summary>
      <ul v-if="connectable_drivers.length">
        <li v-for="driver in connectable_drivers" :key="driver.key">
          <button type="button" :aria-pressed="model === driver.key" @click="choose(driver.key)">{{ driver.name }}</button>
        </li>
      </ul>
      <p v-else>Доступных типов пока нет.</p>
    </details>
    <slot />
  </div>
</template>

<style scoped>
.sensor-type { min-width: 0; }
summary {
  display: flex;
  max-width: 32ch;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  color: var(--accent);
  font-weight: 600;
  cursor: pointer;
  list-style: none;
  overflow-wrap: anywhere;
}
summary::-webkit-details-marker { display: none; }
ul { max-height: min(240px, 38dvh); margin: 0 0 8px; padding: 0; list-style: none; overflow-y: auto; overscroll-behavior: contain; border-block: 1px solid var(--border); }
li + li { border-top: 1px solid var(--border); }
button { width: 100%; min-height: 44px; padding: 8px; border: 0; background: var(--surface); text-align: left; overflow-wrap: anywhere; }
button:hover { background: var(--surface-alt); }
button[aria-pressed='true'] { background: var(--selection-bg); }
p { margin: 4px 0 8px; }
</style>
