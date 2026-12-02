import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/api/client'
import GroupEditor from '@/components/group_editor.vue'
import GroupsView from '@/views/groups_view.vue'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

it('keeps loaded groups editable when a different group fails to load', async () => {
  const point = { id: 10, name: 'A' } as Awaited<ReturnType<typeof api.points>>[number]
  vi.spyOn(api, 'groups').mockResolvedValue([{ id: 1, name: 'Первая' }, { id: 2, name: 'Вторая' }])
  vi.spyOn(api, 'points').mockResolvedValue([point])
  const load_members = vi.spyOn(api, 'group_points')
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValue([point])

  const wrapper = mount(GroupsView, { global: { stubs: { RouterLink: RouterLinkStub } } })
  try {
    await flushPromises()
    const rows = wrapper.findAll('tbody tr')
    expect(rows[0]!.findAll('td')[1]!.text()).toBe('—')
    expect(rows[1]!.findAll('td')[1]!.text()).toBe('1')
    await rows[0]!.trigger('click')
    expect(wrapper.get('[role="alert"]').text()).toContain('Не удалось загрузить состав')
    expect(wrapper.findComponent(GroupEditor).exists()).toBe(false)

    await rows[1]!.trigger('click')
    expect(wrapper.getComponent(GroupEditor).props('members')).toEqual([point])

    await rows[0]!.trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Обновить')!.trigger('click')
    await flushPromises()
    expect(load_members).toHaveBeenCalledTimes(4)
    expect(wrapper.getComponent(GroupEditor).props('members')).toEqual([point])
  } finally {
    wrapper.unmount()
  }
})
