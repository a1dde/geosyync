import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it } from 'vitest'

import { NAVIGATION } from '@/navigation'
import AppShell from '@/components/app_shell.vue'
import { station_connected, station_name, deactivate_station_session } from '@/api/station_session'

const DummyView = defineComponent(() => () => h('div'))

describe('app shell station session', () => {
  let wrapper: ReturnType<typeof mount> | undefined
  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    deactivate_station_session()
  })

  it('keeps configuration tabs unavailable until the station is connected', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/field-node' },
        ...NAVIGATION.map((item) => ({
          path: item.path, name: item.name, component: DummyView,
          meta: { label: item.label, group: item.group },
        })),
      ],
    })
    wrapper = mount(AppShell, { global: { plugins: [router] } })
    await router.push('/field-node')
    await flushPromises()
    expect(wrapper.findAll('.nav-item-disabled')).toHaveLength(NAVIGATION.length - 1)

    station_name.value = 'Field station'
    station_connected.value = true
    await flushPromises()
    expect(wrapper.text()).toContain('Field station')
    expect(wrapper.findAll('.nav-item-disabled')).toHaveLength(0)
  })
})
