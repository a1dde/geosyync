<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  modelValue: string
  options: { value: string; label: string }[]
  placeholder?: string
  ariaLabel?: string
}>(), { placeholder: 'Выберите значение', ariaLabel: 'Выбор значения' })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const menu_style = ref<Record<string, string>>({})
const selected = computed(() => props.options.find((option) => option.value === props.modelValue))

function position_menu(): void {
  const anchor = trigger.value
  if (!anchor) return
  const rect = anchor.getBoundingClientRect()
  const margin = 8
  const gap = 5
  const below = window.innerHeight - rect.bottom - margin - gap
  const above = rect.top - margin - gap
  const place_below = below >= Math.min(220, above) || below >= above
  const available = Math.max(120, Math.min(360, place_below ? below : above))
  const width = Math.min(rect.width, window.innerWidth - margin * 2)
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
  menu_style.value = {
    position: 'fixed',
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${available}px`,
    ...(place_below ? { top: `${Math.min(window.innerHeight - margin, rect.bottom + gap)}px` } : { bottom: `${Math.max(margin, window.innerHeight - rect.top + gap)}px` }),
  }
}

async function show_menu(): Promise<void> {
  open.value = true
  await nextTick()
  position_menu()
  menu.value?.focus({ preventScroll: true })
}
function toggle(): void { if (open.value) close(); else void show_menu() }
function close(): void { open.value = false }
function choose(value: string): void { emit('update:modelValue', value); close() }
function outside(event: PointerEvent): void {
  const target = event.target as Node
  if (!root.value?.contains(target) && !menu.value?.contains(target)) close()
}
function on_keydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value) { close(); trigger.value?.focus() }
}
function reposition(): void { if (open.value) position_menu() }
watch(() => props.options.length, () => { if (!props.options.length) close() })
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('keydown', on_keydown)
  window.addEventListener('resize', reposition)
  window.addEventListener('scroll', reposition, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('keydown', on_keydown)
  window.removeEventListener('resize', reposition)
  window.removeEventListener('scroll', reposition, true)
})
</script>

<template>
  <div ref="root" class="compact-select" :class="{ 'is-open': open }">
    <button ref="trigger" type="button" class="compact-select-trigger" :aria-label="ariaLabel" :aria-expanded="open" aria-haspopup="listbox" @click="toggle">
      <span>{{ selected?.label ?? placeholder }}</span><span class="compact-select-chevron" aria-hidden="true">⌄</span>
    </button>
  </div>
  <Teleport to="body">
    <div v-if="open" ref="menu" class="compact-select-menu" :style="menu_style" role="listbox" tabindex="-1">
      <button v-for="option in options" :key="option.value" type="button" role="option"
        class="compact-select-option" :class="{ selected: option.value === modelValue }"
        :aria-selected="option.value === modelValue" :title="option.label" @click="choose(option.value)">
        {{ option.label }}
      </button>
      <p v-if="!options.length" class="compact-select-empty">Нет доступных значений</p>
    </div>
  </Teleport>
</template>

<style scoped>
.compact-select { position:relative; display:block; width:100%; min-width:0; max-width:100%; box-sizing:border-box; }
.compact-select-trigger { display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; min-width:0; max-width:100%; min-height:44px; box-sizing:border-box; padding:9px 12px; border:1px solid #d7e0e9; border-radius:10px; background:#fff; color:#26384b; text-align:left; box-shadow:0 1px 2px rgb(15 23 42 / .04); }
.compact-select-trigger:hover { border-color:#aab9c9; background:#fbfdff; }
.compact-select-trigger:focus-visible { outline:2px solid #35a9a9; outline-offset:2px; }
.compact-select-trigger span:first-child { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.compact-select-chevron { flex:none; color:#64748b; }
</style>

<style>
.compact-select-menu { z-index:10000; display:block; overflow-x:hidden; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; touch-action:pan-y; padding:6px; border:1px solid #dbe5ed; border-radius:12px; background:#fff; box-shadow:0 16px 38px rgb(15 35 55 / .2); scrollbar-width:thin; scrollbar-color:#aebdca transparent; }
.compact-select-option { display:block; width:100%; min-height:40px; padding:9px 11px; border:0; border-radius:8px; background:transparent; color:#26384b; text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.compact-select-option:hover,.compact-select-option.selected { background:#e8f6f5; color:#075e68; }
.compact-select-empty { margin:0; padding:10px; color:#64748b; }
</style>
