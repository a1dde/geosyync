import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import CompactSelect from '@/components/compact_select.vue'

const options = [
  { value: 'first', label: 'Первый драйвер' },
  { value: 'disabled', label: 'Требует отдельной конфигурации', disabled: true },
  { value: 'third', label: 'Третий драйвер с длинным названием для проверки переноса' },
]

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('CompactSelect', () => {
  it('keeps the menu inside the viewport and opens above when there is not enough room below', async () => {
    const wrapper = mount(CompactSelect, {
      attachTo: document.body,
      props: { modelValue: '', options },
    })
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(320)
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600)
    vi.spyOn(wrapper.get('button').element, 'getBoundingClientRect').mockReturnValue({
      x: 200, y: 550, top: 550, right: 480, bottom: 594, left: 200,
      width: 280, height: 44, toJSON: () => ({}),
    })

    await wrapper.get('.compact-select-trigger').trigger('click')
    await wrapper.vm.$nextTick()

    const menu = document.body.querySelector<HTMLElement>('[role="listbox"]')
    expect(menu).not.toBeNull()
    expect(menu!.style.bottom).toBe('55px')
    expect(menu!.style.top).toBe('')
    expect(Number.parseFloat(menu!.style.left) + Number.parseFloat(menu!.style.width)).toBeLessThanOrEqual(312)
    expect(Number.parseFloat(menu!.style.maxHeight)).toBeLessThanOrEqual(360)
    expect(menu!.querySelector('[role="option"][disabled]')).not.toBeNull()
    wrapper.unmount()
  })

  it('supports keyboard selection while skipping disabled options', async () => {
    const wrapper = mount(CompactSelect, {
      attachTo: document.body,
      props: { modelValue: 'first', options },
    })
    await wrapper.get('.compact-select-trigger').trigger('keydown', { key: 'ArrowDown' })
    await wrapper.vm.$nextTick()
    await wrapper.get('.compact-select-trigger').trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['third'])
    wrapper.unmount()
  })
})
