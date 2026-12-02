import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import ModalDialog from '@/components/modal_dialog.vue'

it('blocks native cancellation and backdrop dismissal during an operation', async () => {
  const wrapper = mount(ModalDialog, {
    props: { title_id: 'dialog-title', is_busy: true },
    slots: { default: '<h2 id="dialog-title">Подтверждение</h2>' },
  })
  try {
    const dialog = wrapper.get('dialog')
    const cancel = new Event('cancel', { cancelable: true })
    dialog.element.dispatchEvent(cancel)
    await dialog.trigger('click')
    expect(cancel.defaultPrevented).toBe(true)
    expect(wrapper.emitted('dismiss')).toBeUndefined()

    await wrapper.setProps({ is_busy: false })
    await wrapper.get('h2').trigger('click')
    expect(wrapper.emitted('dismiss')).toBeUndefined()
    await dialog.trigger('cancel')
    await dialog.trigger('click')
    expect(wrapper.emitted('dismiss')).toHaveLength(2)
  } finally {
    wrapper.unmount()
  }
})
