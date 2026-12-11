import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import EditorPanel from '@/components/editor_panel.vue'

describe('EditorPanel collapse control', () => {
  it('keeps the editor expanded initially and allows collapsing and expanding without discarding its form', async () => {
    const wrapper = mount(EditorPanel, {
      props: { title: 'Настройки датчика' },
      slots: { default: '<label>Название<input value="Датчик 1" /></label>' },
    })

    expect(wrapper.find('form').exists()).toBe(true)
    expect(wrapper.get('button.collapse').text()).toBe('Свернуть')

    await wrapper.get('button.collapse').trigger('click')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.get('button.collapse').text()).toBe('Развернуть')
    expect(wrapper.get('button.collapse').attributes('aria-expanded')).toBe('false')

    await wrapper.get('button.collapse').trigger('click')
    expect(wrapper.find('form').exists()).toBe(true)
    expect(wrapper.get('button.collapse').attributes('aria-expanded')).toBe('true')
  })
})
