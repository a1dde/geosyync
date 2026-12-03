<script setup lang="ts">
import { ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import type { Connection, MeasurementCycle, Point, TpsStation } from '@/api/types'
import EditorPanel from '@/components/editor_panel.vue'
import { use_draft_fields } from '@/composables/use_draft_fields'

const props = defineProps<{ connections: Connection[]; points: Point[]; cycles: MeasurementCycle[]; new_connection_id?: number | null }>()
const emit = defineEmits<{ saved: [station: TpsStation]; cancelled: [] }>()
const draft = ref<Record<string, string>>({ connection: '', point: '', cycle: '', hi: '' })
watch(() => props.new_connection_id, (record_id) => {
  if (record_id != null) draft.value.connection = String(record_id)
})
const fields = use_draft_fields(draft)
const failure = ref('')
const is_saving = ref(false)
const panel = ref<InstanceType<typeof EditorPanel> | null>(null)
defineExpose({ request_cancel: () => panel.value?.request_cancel() })
async function confirm() {
  fields.clear(); failure.value = ''
  const cycle = fields.require_integer('cycle', 'Цикл создания')
  const point_id = fields.require_integer('point', 'Пункт стояния')
  const point = props.points.find((item) => item.id === point_id)
  if (!point) fields.problems.value.point = 'Выберите пункт стояния.'
  const connection = fields.require_integer('connection', 'Подключение')
  const hi = fields.require_number('hi', 'Высота прибора')
  if (hi < 0) fields.problems.value.hi = 'Укажите высоту прибора в метрах.'
  if (!fields.is_valid() || !point) return
  is_saving.value = true
  try {
    const station = await api.create_tps_setup({ northing: point.init_northing, easting: point.init_easting, height: point.init_height, mn: point.m_in ?? 0.001, me: point.m_ie ?? 0.001, mH: point.m_iH ?? 0.002, zerodir: null, hi, n_tilt: null, e_tilt: null, pts_id: point.id, cycle, connection })
    panel.value?.mark_saved()
    emit('saved', station)
  } catch (cause) { failure.value = cause instanceof ApiError ? cause.message : 'Нет связи с системой. Повторите попытку.' } finally { is_saving.value = false }
}
</script>

<template>
  <EditorPanel ref="panel" title="Новая станция" :failure="failure" :is_saving="is_saving" @confirm="confirm" @cancel="emit('cancelled')">
    <label class="wide">
      <span class="field-label">Подключение прибора</span>
      <select v-model="draft.connection">
        <option value="">Выберите подключение</option>
        <option v-for="connection in connections" :key="connection.id" :value="String(connection.id)">{{ connection.name }}</option>
      </select>
      <small v-if="fields.problems.value.connection" class="problem">{{ fields.problems.value.connection }}</small>
    </label>
    <label class="wide"><span class="field-label">Пункт стояния</span><select v-model="draft.point"><option value="">Выберите пункт стояния</option><option v-for="point in points" :key="point.id" :value="String(point.id)">{{ point.name }}</option></select><small v-if="fields.problems.value.point" class="problem">{{ fields.problems.value.point }}</small></label>
    <label><span class="field-label">Цикл создания</span><select v-model="draft.cycle"><option value="">Выберите цикл</option><option v-for="cycle in cycles" :key="cycle.id" :value="String(cycle.id)">{{ cycle.id }} · {{ cycle.date }}</option></select><small v-if="fields.problems.value.cycle" class="problem">{{ fields.problems.value.cycle }}</small></label>
    <label><span class="field-label">Высота прибора, м</span><input v-model="draft.hi" class="numeric short-control" inputmode="decimal" /><small v-if="fields.problems.value.hi" class="problem">{{ fields.problems.value.hi }}</small></label>
  </EditorPanel>
</template>
