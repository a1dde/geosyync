<script setup lang="ts">
import { computed } from 'vue'

const model = defineModel<string>({ required: true })

const props = defineProps<{ is_date_only?: boolean; is_time_only?: boolean }>()
const mask = computed(() => props.is_time_only ? '··:··' : props.is_date_only ? '··.··.····' : '··.··.···· ··:··')
const digit_count = computed(() => props.is_time_only ? 4 : props.is_date_only ? 8 : 12)

function mask_date(event: Event): void {
  const input_element = event.target as HTMLInputElement
  const digits_before_caret = input_element.value.slice(0, input_element.selectionStart ?? 0).replace(/\D/g, '').length
  const digits = input_element.value.replace(/\D/g, '').slice(0, digit_count.value)
  let index = 0
  let caret = 0
  const value = mask.value.replace(/·/g, (placeholder, offset: number) => {
    if (index === digits_before_caret) caret = offset
    return digits[index++] ?? placeholder
  })
  if (digits_before_caret >= digit_count.value) caret = value.length
  model.value = value
  input_element.value = value
  input_element.setSelectionRange(caret, caret)
}

function edit_date(event: InputEvent): void {
  const insert = event.inputType === 'insertText'
  const backward = event.inputType === 'deleteContentBackward'
  if (!event.cancelable || (!insert && !backward && event.inputType !== 'deleteContentForward')) return
  event.preventDefault()
  if (insert && !/^\d+$/.test(event.data ?? '')) return

  const input_element = event.target as HTMLInputElement
  const from = input_element.selectionStart ?? 0
  const to = input_element.selectionEnd ?? from
  const positions = Array.from(mask.value.matchAll(/·/g), (match) => match.index)
  const chars = [...input_element.value]
  for (const position of positions) {
    if (position >= from && position < to) chars[position] = '·'
  }
  const index = positions.findIndex((position) => position >= from)
  let caret = from
  if (insert) {
    if (index === -1) return
    const digits = [...event.data!]
    positions.slice(index, index + digits.length).forEach((position, offset) => {
      chars[position] = digits[offset]!
    })
    caret = positions[index + digits.length] ?? mask.value.length
  } else if (from === to) {
    const target = backward ? positions.filter((position) => position < from).at(-1) : positions[index]
    if (target === undefined) return
    chars[target] = '·'
    caret = target
  }
  input_element.value = chars.join('')
  model.value = input_element.value
  input_element.setSelectionRange(caret, caret)
}
</script>

<template>
  <input class="date-control" :value="model || mask" :placeholder="is_time_only ? 'ЧЧ:ММ' : is_date_only ? 'ДД.ММ.ГГГГ' : 'ДД.ММ.ГГГГ ЧЧ:ММ'" inputmode="numeric"
         @beforeinput="edit_date" @input="mask_date" />
</template>
