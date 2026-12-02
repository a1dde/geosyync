<script setup lang="ts">
import ScheduleDateInput from '@/components/schedule_date_input.vue'
import { INTERVAL_UNITS } from '@/domain/interval'
import type { SensorPollingDraft } from '@/domain/sensor_polling'

const model = defineModel<SensorPollingDraft>({ required: true })
defineProps<{ error?: string }>()
</script>

<template>
  <div class="wide polling-fields">
    <label>
      <span class="field-label">Опрос датчика</span>
      <select v-model="model.independent">
        <option :value="false">В цикле тахеометра</option>
        <option :value="true">По своему расписанию</option>
      </select>
    </label>
    <div v-if="model.independent" class="polling-timing">
      <label class="polling-start">
        <span class="field-label">Начало опроса</span>
        <ScheduleDateInput v-model="model.start" />
      </label>
      <label>
        <span class="field-label">Интервал</span>
        <input v-model="model.interval" class="short-control" inputmode="decimal" />
      </label>
      <label>
        <span class="field-label">Единица времени</span>
        <select v-model="model.unit">
          <option v-for="[value, label] in INTERVAL_UNITS" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
    </div>
    <p v-if="error" class="problem" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.polling-fields { min-width: 0; }
.polling-timing { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 8px; }
.polling-start { grid-column: 1 / -1; }
.polling-timing label { min-width: 0; }
.problem { margin: 4px 0 0; color: var(--danger-text); font-size: 12px; }
@media (max-width: 340px) {
  .polling-timing { grid-template-columns: minmax(0, 1fr); }
}
</style>
