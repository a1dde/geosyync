<script setup lang="ts">
import ConnectionsView from '@/views/connections_view.vue'
import SensorsView from '@/views/sensors_view.vue'

defineProps<{ record_id?: number | null }>()
</script>

<template>
  <SensorsView v-slot="{ assigned }" kind="tps">
    <ConnectionsView :record_id="record_id" :assigned="assigned" />
  </SensorsView>
</template>
