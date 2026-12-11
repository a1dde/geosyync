<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

type SelectOption = { value: string; label: string; disabled?: boolean }
const props = withDefaults(defineProps<{
  modelValue: string
  options: SelectOption[]
  placeholder?: string
  ariaLabel?: string
}>(), { placeholder: 'Выберите значение', ariaLabel: 'Выбор значения' })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const menu_style = ref<Record<string, string>>({})
const active_index = ref(-1)
const selected = computed(() => props.options.find((option) => option.value === props.modelValue))
const enabled_options = computed(() => props.options.filter((option) => !option.disabled))

function position_menu(): void {
  const anchor = trigger.value
  if (!anchor) return
  const rect = anchor.getBoundingClientRect()
  const viewport = window.visualViewport
  const viewport_width = viewport?.width ?? window.innerWidth
  const viewport_height = viewport?.height ?? window.innerHeight
  const viewport_left = viewport?.offsetLeft ?? 0
  const viewport_top = viewport?.offsetTop ?? 0
  const margin = 8
  const gap = 5
  const below = Math.max(0, viewport_top + viewport_height - rect.bottom - margin - gap)
  const above = Math.max(0, rect.top - viewport_top - margin - gap)
  const place_below = below >= Math.min(220, above) || below >= above
  const available = Math.max(0, Math.min(360, place_below ? below : above))
  const max_width = Math.max(0, viewport_width - margin * 2)
  const measured_width = menu.value?.scrollWidth ?? rect.width
  const width = Math.min(max_width, Math.max(rect.width, measured_width))
  const left = Math.max(viewport_left + margin, Math.min(rect.left, viewport_left + viewport_width - width - margin))
  menu_style.value = {
    position: 'fixed',
    left: `${left}px`,
    width: `${width}px`,
    maxWidth: `${max_width}px`,
    maxHeight: `${available}px`,
    ...(place_below
      ? { top: `${Math.min(viewport_top + viewport_height - margin, rect.bottom + gap)}px` }
      : { bottom: `${Math.max(margin, viewport_top + viewport_height - rect.top + gap)}px` }),
  }
}

function focus_active(): void {
  const options = menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)')
  if (!options?.length) return
  const index = Math.max(0, Math.min(active_index.value, options.length - 1))
  active_index.value = index
  options[index]?.focus({ preventScroll: true })
}
async function show_menu(): Promise<void> {
  open.value = true
  const selected_index = enabled_options.value.findIndex((option) => option.value === props.modelValue)
  active_index.value = selected_index >= 0 ? selected_index : 0
  await nextTick()
  position_menu()
  focus_active()
}
function close(restore_focus = false): void {
  open.value = false
  if (restore_focus) nextTick(() => trigger.value?.focus())
}
function toggle(): void { if (open.value) close(); else void show_menu() }
function choose(value: string): void {
  const option = props.options.find((item) => item.value === value)
  if (!option || option.disabled) return
  emit('update:modelValue', value)
  close(true)
}
function move_active(direction: number): void {
  const count = enabled_options.value.length
  if (!count) return
  active_index.value = (active_index.value + direction + count) % count
  focus_active()
}
function on_keydown(event: KeyboardEvent): void {
  const target = event.target as Node | null
  if (!open.value && !trigger.value?.contains(target)) return
  if (open.value && !menu.value?.contains(target) && !trigger.value?.contains(target)) return
  if (!open.value) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      void show_menu()
    }
    return
  }
  if (event.key === 'Escape') { event.preventDefault(); close(true) }
  else if (event.key === 'ArrowDown') { event.preventDefault(); move_active(1) }
  else if (event.key === 'ArrowUp') { event.preventDefault(); move_active(-1) }
  else if (event.key === 'Home') { event.preventDefault(); active_index.value = 0; focus_active() }
  else if (event.key === 'End') { event.preventDefault(); active_index.value = enabled_options.value.length - 1; focus_active() }
  else if (event.key === 'Enter' || event.key === ' ') {
    const option = enabled_options.value[active_index.value]
    if (option) { event.preventDefault(); choose(option.value) }
  }
}
function outside(event: PointerEvent): void {
  const target = event.target as Node
  if (!root.value?.contains(target) && !menu.value?.contains(target)) close()
}
function reposition(): void { if (open.value) position_menu() }
watch(() => props.options.length, () => { if (!props.options.length) close() })
watch(() => props.modelValue, () => {
  if (open.value) {
    active_index.value = enabled_options.value.findIndex((option) => option.value === props.modelValue)
    if (active_index.value < 0) active_index.value = 0
  }
})
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('keydown', on_keydown)
  window.addEventListener('resize', reposition)
  window.addEventListener('scroll', reposition, true)
  window.visualViewport?.addEventListener('resize', reposition)
  window.visualViewport?.addEventListener('scroll', reposition)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('keydown', on_keydown)
  window.removeEventListener('resize', reposition)
  window.removeEventListener('scroll', reposition, true)
  window.visualViewport?.removeEventListener('resize', reposition)
  window.visualViewport?.removeEventListener('scroll', reposition)
})
</script>

<template>
  <div ref="root" class="compact-select" :class="{ 'is-open': open }">
    <button ref="trigger" type="button" class="compact-select-trigger" :aria-label="ariaLabel" :aria-expanded="open" aria-haspopup="listbox" @click="toggle">
      <span class="compact-select-value">{{ selected?.label ?? placeholder }}</span><span class="compact-select-chevron" aria-hidden="true"></span>
    </button>
  </div>
  <Teleport to="body">
    <div v-if="open" ref="menu" class="compact-select-menu" :style="menu_style" role="listbox" :aria-label="ariaLabel" tabindex="-1">
      <button v-for="option in options" :key="option.value" type="button" role="option"
        class="compact-select-option" :class="{ selected: option.value === modelValue }"
        :disabled="option.disabled" :aria-selected="option.value === modelValue"
        :tabindex="enabled_options[active_index]?.value === option.value ? 0 : -1"
        :title="option.label" @click="choose(option.value)">
        {{ option.label }}
      </button>
      <p v-if="!enabled_options.length" class="compact-select-empty">Нет доступных значений</p>
    </div>
  </Teleport>
</template>

<style scoped>
.compact-select { position:relative; display:block; width:100%; min-width:0; max-width:100%; box-sizing:border-box; }
.compact-select-trigger { display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; min-width:0; max-width:100%; min-height:44px; box-sizing:border-box; padding:9px 12px; border:1px solid #d7e0e9; border-radius:10px; background:#fff; color:#26384b; text-align:left; box-shadow:0 1px 2px rgb(15 23 42 / .04); }
.compact-select-trigger:hover { border-color:#aab9c9; background:#fbfdff; }
.compact-select-trigger:focus-visible { outline:2px solid #35a9a9; outline-offset:2px; }
.compact-select-value { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.compact-select-chevron { flex:none; width:8px; height:8px; margin:0 3px 4px 0; border-right:2px solid currentColor; border-bottom:2px solid currentColor; opacity:.72; transform:rotate(45deg); transform-origin:center; transition:transform .16s ease; }
.is-open .compact-select-chevron { transform:rotate(225deg); }
</style>

<style>
.compact-select-menu { z-index:10000; display:block; box-sizing:border-box; overflow-x:hidden; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; touch-action:pan-y; padding:6px; border:1px solid #dbe5ed; border-radius:12px; background:#fff; box-shadow:0 16px 38px rgb(15 35 55 / .2); scrollbar-width:thin; scrollbar-color:#aebdca transparent; }
.compact-select-option { display:block; width:100%; min-height:40px; padding:9px 11px; border:0; border-radius:8px; background:transparent; color:#26384b; text-align:left; white-space:normal; overflow-wrap:anywhere; }
.compact-select-option:hover,.compact-select-option:focus-visible,.compact-select-option.selected { outline:none; background:#e8f6f5; color:#075e68; }
.compact-select-option:disabled { color:#9aa5b1; cursor:not-allowed; }
.compact-select-empty { margin:0; padding:10px; color:#64748b; }
</style>
