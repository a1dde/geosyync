import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import StationResultPanel from '@/components/station_result_panel.vue'

describe('StationResultPanel system information rendering', () => {
  it('formats system metrics even when passed as a regular object result', () => {
    const wrapper = mount(StationResultPanel, { props: {
      title: 'Системная информация',
      result: {
        os: { name: 'Linux', kernel_release: '6.1', architecture: 'aarch64', hostname: 'field-node' },
        runtime: { uptime_seconds: 93784, cpu_count: 4, load_average_1_5_15: [0.25, 0.5, 0.75] },
        memory: { total_bytes: 1073741824, used_bytes: 536870912, available_bytes: 536870912 },
        filesystem: { path: '/data', total_bytes: 8589934592, used_bytes: 6442450944, free_bytes: 2147483648 },
      },
    } })
    const output = wrapper.get('.system-info-panel').text()
    expect(output).toContain('Время работы')
    expect(output).toContain('01:02:03:04')
    expect(output).toContain('1 ГБ')
    expect(output).not.toContain('1073741824')
    expect(wrapper.findComponent({ name: 'JsonTreeViewer' }).exists()).toBe(false)
    expect(wrapper.find('pre').exists()).toBe(false)
  })

  it('renders the dedicated system information block for nested API envelopes', () => {
    const wrapper = mount(StationResultPanel, { props: {
      title: 'СИСТЕМНАЯ ИНФОРМАЦИЯ',
      result: { data: { system_info: {
        runtime: { python_version: '3.12.16', pid: 7, cpu_count: 16, uptime_seconds: 6812.32, load_average_1_5_15: [0.1, 0.1, 0.03] },
        memory: { total_bytes: 14522642432, available_bytes: 13590122496, used_bytes: 932519936 },
        filesystem: { path: '/var/lib/geosync/data', total_bytes: 1081101176832, used_bytes: 2446659584, free_bytes: 1023662161920 },
      } } },
    } })
    expect(wrapper.find('.system-info-panel').exists()).toBe(true)
    expect(wrapper.text()).toContain('13,53 ГБ')
    expect(wrapper.text()).toContain('Версия Python')
    expect(wrapper.find('pre').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'JsonTreeViewer' }).exists()).toBe(false)
  })

})
