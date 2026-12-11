import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import SensorTypePicker from '@/components/sensor_type_picker.vue'
import type { SensorDriver } from '@/api/types'

const drivers: SensorDriver[] = [
  {
    key: 'inclinometer/nivel210', name: 'Leica Nivel210', sensor_type: 'inclinometer',
    description: 'Двухосевой инклинометр', observations: ['getXYTemperature'],
    link_modes: ['rs232'], serial_baud: 9600, bus_address: null,
    default_observation: 'getXYTemperature',
  },
  {
    key: 'gnss/spider_http', name: 'GNSS Spider (HTTP)', sensor_type: 'gnss',
    description: 'Requires site and receiver configuration', observations: ['position'],
    link_modes: ['tcp'], serial_baud: null, bus_address: null,
    default_observation: 'position',
  },
]

describe('SensorTypePicker', () => {
  it('requires an explicit driver selection and does not select the first catalog item', () => {
    const wrapper = mount(SensorTypePicker, { props: { modelValue: '', drivers }, attachTo: document.body })
    const trigger = wrapper.get('.compact-select-trigger')
    expect(trigger.text()).toContain('Выберите драйвер из каталога станции')
    expect(trigger.attributes('aria-haspopup')).toBe('listbox')
    expect(wrapper.find('.compact-select-menu').exists()).toBe(false)
    wrapper.unmount()
  })

  it('emits the selected Field_Node driver key', async () => {
    const wrapper = mount(SensorTypePicker, { props: { modelValue: '', drivers }, attachTo: document.body })
    await wrapper.get('.compact-select-trigger').trigger('click')
    const option = document.body.querySelector('[role=option]:not(:disabled)') as HTMLButtonElement
    expect(option).not.toBeNull()
    option.click()
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['inclinometer/nivel210'])
    wrapper.unmount()
  })
})
