/**
 * The editor shows sigmas in millimetres and stores them in metres. A mistake in
 * that conversion would corrupt data silently, so it is pinned here in both
 * directions.
 */
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/api/client'
import type { Point } from '@/api/types'
import PointEditor from '@/components/point_editor.vue'

const CYCLES = [{ id: 7, date: '2026-08-13T00:00:00' }]
const STATUSES = [{ id: 1, name: 'active' }]

const POINT: Point = {
  id: 42,
  name: 'M12',
  base_name: 12,
  prefix: 'M',
  postfix: null,
  init_northing: 6543210,
  init_easting: 432100,
  init_height: 155.789,
  m_in: 0.0015,
  m_ie: 0.0025,
  m_iH: null,
  reflector_const: 0.0345,
  hv: 0.25,
  create_cycle: 7,
  decrease_cycle: null,
  status: 1,
  reclaimed_to: null,
}

function editor(point: Point | null) {
  return mount(PointEditor, {
    props: { point, statuses: STATUSES, cycles: CYCLES },
  })
}

async function submit(wrapper: ReturnType<typeof editor>) {
  await wrapper.find('form').trigger('submit')
  await Promise.resolve()
}

function field(wrapper: ReturnType<typeof editor>, label: string) {
  const found = wrapper
    .findAll('label')
    .find((entry) => entry.text().startsWith(label))
  if (!found) {
    throw new Error(`No field labelled ${label}`)
  }
  return found.find('input')
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('point editor', () => {
  it('keeps unsaved edits when the operator dismisses the discard prompt', async () => {
    const discard = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const wrapper = editor(POINT)
    const sigma = field(wrapper, 'σN, мм')
    await sigma.setValue('3.5')
    await wrapper.get('.sheet-backdrop').trigger('click')
    expect(discard).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('cancelled')).toBeUndefined()
    expect(sigma.element.value).toBe('3.5')
    await wrapper.get('.close').trigger('click')
    expect(wrapper.emitted('cancelled')).toHaveLength(1)
  })

  it('shows a stored sigma in millimetres', () => {
    const wrapper = editor(POINT)

    expect(field(wrapper, 'σN, мм').element.value).toBe('1.5')
    expect(field(wrapper, 'σE, мм').element.value).toBe('2.5')
    // An absent sigma stays empty rather than becoming zero.
    expect(field(wrapper, 'σH, мм').element.value).toBe('')
  })

  it('sends sigmas back in metres', async () => {
    const update = vi.spyOn(api, 'update_point').mockResolvedValue(POINT)
    const wrapper = editor(POINT)

    await field(wrapper, 'σN, мм').setValue('3.5')
    await submit(wrapper)

    expect(update).toHaveBeenCalledTimes(1)
    const [record_id, body] = update.mock.calls[0]!
    expect(record_id).toBe(42)
    expect(body.m_in).toBeCloseTo(0.0035, 12)
    expect(body.m_ie).toBeCloseTo(0.0025, 12)
    expect(body.m_iH).toBeNull()
  })

  it('keeps coordinates and the reflector constant unscaled', async () => {
    const update = vi.spyOn(api, 'update_point').mockResolvedValue(POINT)
    const wrapper = editor(POINT)

    await submit(wrapper)

    const [, body] = update.mock.calls[0]!
    expect(body.init_northing).toBe(6543210)
    expect(body.init_easting).toBe(432100)
    expect(body.reflector_const).toBe(0.0345)
    expect(body.hv).toBe(0.25)
  })

  it('refuses an empty form without calling the backend', async () => {
    const create = vi.spyOn(api, 'create_point')
    const wrapper = editor(null)

    await submit(wrapper)

    expect(create).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Заполните поле «Номер пункта»')
    expect(wrapper.text()).toContain('Заполните поле «Состояние»')
  })

  it('refuses a fractional base name', async () => {
    const create = vi.spyOn(api, 'create_point')
    const wrapper = editor(null)

    await field(wrapper, 'Номер пункта').setValue('12.5')
    await submit(wrapper)

    expect(create).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('В поле «Номер пункта» введите целое число')
  })

  it('reports a rejected write instead of claiming success', async () => {
    const { ApiError } = await import('@/api/client')
    vi.spyOn(api, 'update_point').mockRejectedValue(
      new ApiError(409, 'Cannot add or update a child row'),
    )
    const wrapper = editor(POINT)

    await submit(wrapper)
    await Promise.resolve()

    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(wrapper.text()).toContain('Данные уже изменились')
  })

  it('offers a decrease cycle only when editing', () => {
    expect(editor(POINT).text()).toContain('Цикл вывода из работы')
    expect(editor(null).text()).not.toContain('Цикл вывода из работы')
  })
})
