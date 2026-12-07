import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NAVIGATION } from '@/navigation'
import AppShell from '@/components/app_shell.vue'

const mocks = vi.hoisted(() => ({
  current_project: vi.fn<() => Promise<string>>(),
}))

vi.mock('@/api/client', () => ({
  api: {
    current_project: mocks.current_project,
  },
}))

const DummyView = defineComponent(() => () => h('div'))

describe('app shell project context', () => {
  let wrapper: ReturnType<typeof mount> | undefined

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    vi.clearAllMocks()
  })

  it('skips project loading on Узел and loads it on other sections', async () => {
    mocks.current_project.mockResolvedValue('Тестовый объект')

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/field-node' },
        ...NAVIGATION.map((item) => ({
          path: item.path,
          name: item.name,
          component: DummyView,
          meta: { label: item.label, group: item.group },
        })),
      ],
    })
    wrapper = mount(AppShell, { global: { plugins: [router] } })
    await router.push('/field-node')
    await flushPromises()

    expect(mocks.current_project).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('Тестовый объект')

    await router.push('/points')
    await flushPromises()

    expect(mocks.current_project).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('Тестовый объект')

    await router.push('/field-node')
    await flushPromises()

    expect(wrapper.text()).not.toContain('Тестовый объект')
    expect(mocks.current_project).toHaveBeenCalledTimes(1)
  })
})
