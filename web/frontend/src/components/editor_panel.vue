<script setup lang="ts">
/**
 * The right-hand panel every editor lives in: heading, failure notice, fields,
 * and the Confirm / Cancel pair. Keeping it in one place means a form cannot
 * quietly grow a different set of actions from its neighbours.
 */
import { inject, ref } from 'vue'
import { matchedRouteKey, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'

const props = withDefaults(
  defineProps<{
    title: string
    failure?: string
    is_saving?: boolean
    is_busy?: boolean
    is_dirty?: boolean
    /** Field columns on a wide screen. One column on a phone regardless. */
    columns?: number
  }>(),
  { failure: '', is_saving: false, columns: 2 },
)

const emit = defineEmits<{ confirm: []; cancel: [] }>()
const has_input = ref(false)
const collapsed = ref(false)

function can_discard(): boolean {
  return !props.is_saving && !props.is_busy && (!(props.is_dirty ?? has_input.value)
    || window.confirm('Отбросить несохранённые изменения?'))
}

function request_cancel(): void {
  if (can_discard()) emit('cancel')
}

function mark_saved(): void {
  has_input.value = false
}

defineExpose({ can_discard, request_cancel, mark_saved })

if (inject(matchedRouteKey, null)?.value) {
  onBeforeRouteLeave(can_discard)
  onBeforeRouteUpdate(can_discard)
}
</script>

<template>
  <!-- Phones and tablets: the panel is a sheet over the content; tapping outside cancels. -->
  <div class="sheet-backdrop" aria-hidden="true" @click="request_cancel"></div>
  <aside class="panel editor" :aria-label="title">
    <header class="editor-head">
      <h2>{{ title }}</h2>
      <div class="editor-head-actions">
        <button class="collapse" type="button" :aria-expanded="!collapsed" @click="collapsed = !collapsed">
          {{ collapsed ? 'Развернуть' : 'Свернуть' }}
        </button>
        <button
        class="close"
        type="button"
        aria-label="Закрыть"
        :disabled="is_saving || is_busy"
        @click="request_cancel"
      >
        ×
        </button>
      </div>
    </header>

    <!-- Row actions the page header holds on a desktop; the sheet covers it on a phone. -->
    <template v-if="!collapsed">
    <div v-if="$slots.tools" class="tools">
      <slot name="tools" />
    </div>

    <p v-if="failure" class="notice notice-error">{{ failure }}</p>

    <form @submit.prevent="!is_saving && !is_busy && emit('confirm')"
          @input="has_input = true" @change="has_input = true">
      <div class="form-grid" :style="{ '--field-columns': columns }">
        <slot />
      </div>

      <slot name="hint" />

      <div class="actions">
        <button class="btn btn-primary" type="submit" :disabled="is_saving || is_busy">
          {{ is_saving ? 'Сохраняем…' : 'Сохранить' }}
        </button>
        <button class="btn" type="button" :disabled="is_saving || is_busy" @click="request_cancel">
          Отмена
        </button>
      </div>
    </form>
    </template>
  </aside>
</template>

<style scoped>
.editor {
  padding: 14px 16px;
}

.editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

h2 {
  font-size: 14px;
  min-width: 0;
}

.editor-head-actions { display:flex; align-items:center; gap:8px; flex:0 0 auto; }
.collapse { border:1px solid var(--border); border-radius:8px; padding:6px 10px; background:var(--surface); color:var(--text-secondary); font:inherit; font-size:12px; cursor:pointer; }
.collapse:hover { border-color:var(--accent); color:var(--text); }

.close {
  display: none;
  width: var(--touch-target);
  height: var(--touch-target);
  margin: -10px -10px -10px 0;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 24px;
  line-height: 1;
}

.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.tools :deep(.btn) {
  flex: 1 1 130px;
  min-width: 0;
}

.form-grid :deep(.problem) {
  display: block;
  margin-top: 3px;
  color: var(--danger-text);
  font-size: 12px;
}

.actions .btn { flex: 1 1 100px; }

.dialog .editor { padding: 0; border: 0; box-shadow: none; }
.dialog .sheet-backdrop { display: none; }

:deep(.hint) {
  margin: 12px 0 0;
  color: var(--text-secondary);
  font-size: 12px;
}

/* Phones and tablets: a bottom sheet, so the list keeps its place underneath. */
@media (max-width: 1024px) {
  .editor {
    position: fixed;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 30;
    width: min(720px, 100%);
    max-height: calc(100vh - 12px);
    max-height: calc(100dvh - 12px - env(safe-area-inset-top));
    margin: 0 auto;
    padding: 0 16px calc(12px + env(safe-area-inset-bottom));
    overflow-y: auto;
    overscroll-behavior: contain;
    border-radius: 10px 10px 0 0;
    box-shadow: 0 -8px 24px rgb(0 0 0 / 0.18);
  }

  .editor-head {
    position: sticky;
    top: 0;
    z-index: 1;
    margin: 0 -16px 10px;
    padding: 12px 16px 8px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }

  h2 {
    font-size: 16px;
  }

  .close {
    display: block;
  }
  .editor-head-actions { gap:6px; }
  .collapse { min-height:36px; }

  .tools {
    display: flex;
  }

  .actions {
    position: sticky;
    bottom: calc(-12px - env(safe-area-inset-bottom));
    margin: 12px -16px 0;
    padding: 10px 16px 12px;
    background: var(--surface);
    border-top: 1px solid var(--border);
  }

  /* Inside a dialog the dialog is already the sheet. */
  .dialog .editor {
    position: static;
    width: auto;
    max-height: none;
    padding: 0;
    overflow: visible;
    border: none;
    box-shadow: none;
  }

  .dialog .editor-head {
    position: static;
    margin: 0 0 10px;
    padding: 0;
    border-bottom: none;
  }

  .dialog .close {
    display: none;
  }

  .dialog .actions {
    position: static;
    margin: 12px 0 0;
    padding: 10px 0 0;
  }
}

</style>
