<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{ title_id: string; is_busy: boolean }>()
const emit = defineEmits<{ dismiss: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)

function dismiss(): void {
  if (!props.is_busy) emit('dismiss')
}

onMounted(() => dialog.value?.showModal?.())
onBeforeUnmount(() => dialog.value?.close?.())
</script>

<template>
  <dialog
    ref="dialog"
    class="overlay"
    :aria-labelledby="title_id"
    @cancel.prevent="dismiss"
    @click.self="dismiss"
  >
    <section class="dialog panel">
      <slot />
    </section>
  </dialog>
</template>

<style scoped>
dialog.overlay {
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  border: 0;
  overflow: hidden;
  color: inherit;
}

dialog.overlay:not([open]) {
  display: none;
}

dialog::backdrop {
  background: transparent;
}
</style>
