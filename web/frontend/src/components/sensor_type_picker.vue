<script setup lang="ts">
import { computed } from 'vue'
import type { SensorDriver } from '@/api/types'

const props = defineProps<{ drivers: SensorDriver[] }>()
const model = defineModel<string>({ required: true })

// The catalog is sourced from Field_Node when a station session is active.
// Keep non-configurable catalog entries visible but disabled with an explicit
// explanation; never silently substitute the first driver in the list.
const catalog_drivers = computed(() => props.drivers.slice()
  .sort((left, right) => left.name.localeCompare(right.name, 'ru')))
const selected = computed(() => catalog_drivers.value.find((driver) => driver.key === model.value) ?? null)
function is_configurable(driver: SensorDriver): boolean {
  return driver.observations.length > 0
    && driver.key !== 'gnss/spider_http'
    && driver.key !== 'datalogger/cr1000'
}
</script>

<template>
  <label class="sensor-type wide">
    <span class="field-label">Драйвер датчика</span>
    <select v-model="model" required :disabled="!catalog_drivers.length">
      <option value="" disabled>Выберите драйвер из каталога станции</option>
      <option v-for="driver in catalog_drivers" :key="driver.key" :value="driver.key"
              :disabled="!is_configurable(driver)">
        {{ driver.name }} · {{ driver.sensor_type }}{{ is_configurable(driver) ? '' : ' · требует отдельной конфигурации' }}
      </option>
    </select>
    <small v-if="selected?.description" class="driver-description">{{ selected.description }}</small>
    <small v-else-if="!catalog_drivers.length" class="driver-description">
      Станция не вернула драйверов. Проверьте подключение к Field_Node и каталог sensors/.
    </small>
    <small v-else-if="selected && !is_configurable(selected)" class="driver-description">
      Этот драйвер присутствует в Field_Node, но текущая форма не содержит всех необходимых параметров для его настройки.
    </small>
    <slot />
  </label>
</template>

<style scoped>
.sensor-type { display: grid; gap: 6px; min-width: 0; width: 100%; }
.sensor-type select { box-sizing: border-box; width: 100%; min-width: 0; max-width: 100%; }
.driver-description { display: block; color: var(--muted, #667085); line-height: 1.4; overflow-wrap: anywhere; }
</style>
