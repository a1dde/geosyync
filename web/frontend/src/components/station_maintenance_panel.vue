<script setup lang="ts">
import { ref } from 'vue'
import { delete_station_measurements, run_station_command } from '@/api/station_client'
import { station_connected, station_connection } from '@/api/station_session'

const busy = ref(false)
const error = ref('')
const message = ref('')

async function delete_all_measurements(): Promise<void> {
  if (!station_connected.value || busy.value) return
  if (!window.confirm('Удалить все Measurements на станции? Это действие нельзя отменить.')) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await delete_station_measurements(station_connection.value)
    message.value = 'Все Measurements удалены.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось удалить Measurements.'
  } finally { busy.value = false }
}

async function clear_station_logs(): Promise<void> {
  if (!station_connected.value || busy.value) return
  if (!window.confirm('Очистить журналы Field_Node, включая ротированные логи? Это действие нельзя отменить.')) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await run_station_command(station_connection.value, 'clear_logs', {})
    message.value = 'Журналы станции очищены.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось очистить журналы.'
  } finally { busy.value = false }
}
</script>

<template>
  <section v-if="station_connected" class="panel maintenance-panel" aria-labelledby="maintenance-title">
    <div>
      <h2 id="maintenance-title">Обслуживание станции</h2>
      <p class="muted">Удаление измерений и очистка журналов Field_Node. Каждая операция требует подтверждения.</p>
    </div>
    <div class="maintenance-actions">
      <button class="btn btn-danger" :disabled="busy" @click="delete_all_measurements">
        {{ busy ? 'Выполняется…' : 'Удалить все Measurements' }}
      </button>
      <button class="btn btn-danger" :disabled="busy" @click="clear_station_logs">
        {{ busy ? 'Выполняется…' : 'Очистить логи' }}
      </button>
    </div>
    <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
    <p v-else-if="message" class="notice" role="status">{{ message }}</p>
  </section>
</template>

<style scoped>
.maintenance-panel { display:grid; gap:14px; margin-bottom:16px; padding:20px; border:1px solid #e4caca; background:linear-gradient(135deg,#fff,#fff8f7); }
.maintenance-panel h2 { margin-bottom:6px; }
.maintenance-panel p { margin-top:0; }
.maintenance-actions { display:flex; flex-wrap:wrap; gap:10px; }
@media(max-width:600px) {
  .maintenance-actions { display:grid; grid-template-columns:1fr; }
  .maintenance-actions .btn { width:100%; min-height:44px; white-space:normal; }
}
</style>
