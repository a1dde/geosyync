/**
 * What the three new editors send. The risky parts are the interval conversion and
 * the connection fields that must be cleared when the link mode changes.
 */
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, api } from '@/api/client'
import type { Connection, CycleSequence, Group, Point, Sensor } from '@/api/types'
import ConnectionEditor from '@/components/connection_editor.vue'
import GroupEditor from '@/components/group_editor.vue'
import SensorEditor from '@/components/sensor_editor.vue'
import SequenceEditor from '@/components/sequence_editor.vue'

const GROUP: Group = { id: 3, name: 'Tunnel ring' }

const CONNECTION: Connection = {
  id: 5,
  name: 'TPS line',
  serial_port: 'COM3',
  baud: 9600,
  bus_address: null,
  link_mode: 'rs232',
  enabled: 1,
  initialize_on_start: 1,
  tcp_host: null,
  tcp_port: null,
}

const SENSOR: Sensor = {
  id: 8,
  name: 'Inclinometer chain',
  cols_per_obs: 3,
  point: 12,
  connection: 5,
  driver_key: 'geotech/piezometer',
}

const SENSOR_DRIVERS = [{
  key: 'geotech/piezometer',
  name: 'Campbell piezometer',
  sensor_type: 'piezometer',
  description: 'Pore pressure sensor',
  observations: ['readTable'],
  default_observation: 'readTable',
}]

const SEQUENCE: CycleSequence = {
  id: 2,
  name: 'Hourly',
  period_seconds: 4 * 3600,
  start_datetime: '2026-08-13T09:00:00',
  end_datetime: null,
  enabled: 1,
  continuously: 1,
  method: 1,
}

function field_of(wrapper: ReturnType<typeof mount>, label: string) {
  const found = wrapper
    .findAll('label')
    .find((entry) => entry.text().startsWith(label))
  if (!found) {
    throw new Error(`No field labelled ${label}`)
  }
  return found
}

async function choose_compact_option(wrapper: ReturnType<typeof mount>, trigger_label: string, option_text: string): Promise<void> {
  await wrapper.get(`[aria-label="${trigger_label}"]`).trigger('click')
  await flushPromises()
  const option = Array.from(document.querySelectorAll<HTMLElement>('.compact-select-option'))
    .find((item) => item.textContent?.includes(option_text))
  if (!option) throw new Error(`Compact option not found: ${option_text}`)
  option.click()
  await flushPromises()
}

async function submit(wrapper: ReturnType<typeof mount>) {
  await wrapper.find('form').trigger('submit')
  await Promise.resolve()
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('group editor', () => {
  it('creates a group by name', async () => {
    const create = vi.spyOn(api, 'create_group').mockResolvedValue(GROUP)
    const wrapper = mount(GroupEditor, { props: { group: null }, global: { stubs: { RouterLink: true } } })

    await field_of(wrapper, 'Название').find('input').setValue('Tunnel ring')
    await submit(wrapper)

    expect(create).toHaveBeenCalledWith({ name: 'Tunnel ring' })
  })

  it('refuses an empty name without calling the backend', async () => {
    const create = vi.spyOn(api, 'create_group')
    const wrapper = mount(GroupEditor, { props: { group: null }, global: { stubs: { RouterLink: true } } })

    await submit(wrapper)

    expect(create).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Заполните поле «Название»')
  })

  it('renames an existing group', async () => {
    const update = vi.spyOn(api, 'update_group').mockResolvedValue(GROUP)
    const wrapper = mount(GroupEditor, { props: { group: GROUP }, global: { stubs: { RouterLink: true } } })

    await field_of(wrapper, 'Название').find('input').setValue('Ring 2')
    await submit(wrapper)

    expect(update).toHaveBeenCalledWith(3, { name: 'Ring 2' })
  })
})

describe('connection editor', () => {
  const autodetect_button = (wrapper: ReturnType<typeof mount>) =>
    wrapper.findAll('button').find((b) => b.text().includes('Найти тахеометр'))!

  it('fills port and baud from auto-detect and saves only on Confirm', async () => {
    const detect = vi.spyOn(api, 'autodetect_tps').mockResolvedValue({
      ports: ['COM5'], baud: 19200, tried_ports: ['COM5'], tried_bauds: [9600, 19200],
      skipped_ports: [], already_open: false, log: [],
    })
    const create = vi.spyOn(api, 'create_connection').mockResolvedValue(CONNECTION)
    const wrapper = mount(ConnectionEditor, { props: { connection: null } })

    await autodetect_button(wrapper).trigger('click')
    await flushPromises()
    expect(detect).toHaveBeenCalledWith(9600)
    expect(create).not.toHaveBeenCalled()
    expect((field_of(wrapper, 'Порт').find('input').element as HTMLInputElement).value).toBe('COM5')
    expect((field_of(wrapper, 'Скорость обмена').find('input').element as HTMLInputElement).value).toBe('19200')

    await field_of(wrapper, 'Название').find('input').setValue('Тахеометры')
    await submit(wrapper)
    expect(create.mock.calls[0]![0]).toMatchObject({ serial_port: 'COM5', baud: 19200 })
  })

  it('lets the operator choose when several ports answer', async () => {
    vi.spyOn(api, 'autodetect_tps').mockResolvedValue({
      ports: ['COM5', 'COM8'], baud: 115200, tried_ports: ['COM5', 'COM8'], tried_bauds: [115200],
      skipped_ports: [], already_open: false, log: [],
    })
    const wrapper = mount(ConnectionEditor, { props: { connection: null } })
    await autodetect_button(wrapper).trigger('click')
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'COM8')!.trigger('click')
    expect((field_of(wrapper, 'Порт').find('input').element as HTMLInputElement).value).toBe('COM8')
    expect((field_of(wrapper, 'Скорость обмена').find('input').element as HTMLInputElement).value).toBe('115200')
  })

  it('says what was tried when nothing answers, and hides the button on TCP', async () => {
    vi.spyOn(api, 'autodetect_tps').mockResolvedValue({
      ports: [], baud: null, tried_ports: ['COM4'], tried_bauds: [9600, 115200],
      skipped_ports: ['COM7'], already_open: false, log: [],
    })
    const wrapper = mount(ConnectionEditor, { props: { connection: null } })
    await autodetect_button(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Тахеометр не ответил')
    expect(wrapper.text()).toContain('COM4')

    await field_of(wrapper, 'Способ подключения').find('select').setValue('tcp')
    expect(wrapper.findAll('button').some((b) => b.text().includes('Найти тахеометр'))).toBe(false)
  })

  it('sends no bus address or TCP details on a serial link', async () => {
    const create = vi.spyOn(api, 'create_connection').mockResolvedValue(CONNECTION)
    const wrapper = mount(ConnectionEditor, { props: { connection: null } })

    await field_of(wrapper, 'Название').find('input').setValue('TPS line')
    await field_of(wrapper, 'Порт').find('input').setValue('COM3')
    await submit(wrapper)

    const body = create.mock.calls[0]![0]
    expect(body.link_mode).toBe('rs232')
    expect(body.bus_address).toBeNull()
    expect(body.tcp_host).toBeNull()
    expect(body.tcp_port).toBeNull()
    expect(body.baud).toBe(9600)
  })

  it('shows only the fields the chosen link mode uses', async () => {
    const wrapper = mount(ConnectionEditor, { props: { connection: null } })
    const labels = () => wrapper.findAll('label').map((entry) => entry.text())

    expect(labels().some((text) => text.startsWith('Адрес на шине'))).toBe(false)
    expect(labels().some((text) => text.startsWith('Адрес прибора'))).toBe(false)

    await field_of(wrapper, 'Способ подключения').find('select').setValue('rs485')
    expect(labels().some((text) => text.startsWith('Адрес на шине'))).toBe(true)
    expect(labels().some((text) => text.startsWith('Адрес прибора'))).toBe(false)

    await field_of(wrapper, 'Способ подключения').find('select').setValue('tcp')
    expect(labels().some((text) => text.startsWith('Адрес на шине'))).toBe(false)
    expect(labels().some((text) => text.startsWith('Адрес прибора'))).toBe(true)
    expect(labels().some((text) => text.startsWith('Сетевой порт'))).toBe(true)

    await field_of(wrapper, 'Способ подключения').find('select').setValue('rs232')
    expect(labels().some((text) => text.startsWith('Адрес на шине'))).toBe(false)
    expect(labels().some((text) => text.startsWith('Адрес прибора'))).toBe(false)
  })

  it('keeps the bus address only for an RS-485 link', async () => {
    const create = vi.spyOn(api, 'create_connection').mockResolvedValue(CONNECTION)
    const wrapper = mount(ConnectionEditor, { props: { connection: null } })

    await field_of(wrapper, 'Название').find('input').setValue('Bus line')
    await field_of(wrapper, 'Порт').find('input').setValue('COM4')
    await field_of(wrapper, 'Способ подключения').find('select').setValue('rs485')
    await field_of(wrapper, 'Адрес на шине').find('input').setValue('7')
    await submit(wrapper)

    expect(create.mock.calls[0]![0].bus_address).toBe(7)
  })

  it('drops a TCP port that no longer applies after switching to serial', async () => {
    const update = vi.spyOn(api, 'update_connection').mockResolvedValue(CONNECTION)
    const tcp: Connection = {
      ...CONNECTION,
      link_mode: 'tcp',
      tcp_host: '10.0.0.9',
      tcp_port: 6543,
    }
    const wrapper = mount(ConnectionEditor, { props: { connection: tcp } })

    await field_of(wrapper, 'Способ подключения').find('select').setValue('rs232')
    await submit(wrapper)

    // The unique tcp_port column would otherwise keep blocking another link.
    const body = update.mock.calls[0]![1]
    expect(body.tcp_port).toBeNull()
    expect(body.tcp_host).toBeNull()
  })
})

describe('sensor editor', () => {
  it('saves a catalog driver and its config on the existing connection', async () => {
    const create = vi.spyOn(api, 'create_sensor').mockResolvedValue(SENSOR)
    const update_connection = vi.spyOn(api, 'update_connection').mockResolvedValue(CONNECTION)
    const wrapper = mount(SensorEditor, {
      props: {
        sensor: null,
        points: [{ id: 12, name: 'P1' } as Point],
        connections: [CONNECTION],
        drivers: SENSOR_DRIVERS.map((driver) => ({ ...driver, readings: { readTable: { pressure: 'kPa', temperature: 'C' } } })),
      },
    })

    await field_of(wrapper, 'Название').find('input').setValue('Piezometer')
    await choose_compact_option(wrapper, 'Драйвер датчика', 'Campbell piezometer')
    expect(wrapper.text()).toContain('Давление · kPa, Температура · C')
    await field_of(wrapper, 'Пункт').find('select').setValue('12')
    await field_of(wrapper, 'Подключение прибора').find('select').setValue('5')
    await flushPromises()
    await submit(wrapper)
    await flushPromises()

    expect(wrapper.text()).not.toContain('Driver config (JSON)')
    expect(update_connection).toHaveBeenCalledWith(5, {
      config_json: {
        kind: 'sensor',
        sensor_config: {
          observation: 'readTable',
        },
      },
    })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      driver_key: 'geotech/piezometer',
      connection: 5,
      cols_per_obs: 2,
      channel_names: ['pressure', 'temperature'],
    }))
  })

  it('creates a sensor and its inline connection from one form', async () => {
    const create_connection = vi.spyOn(api, 'create_connection').mockResolvedValue(CONNECTION)
    const create_sensor = vi.spyOn(api, 'create_sensor').mockResolvedValue(SENSOR)
    const wrapper = mount(SensorEditor, {
      props: {
        sensor: null, points: [{ id: 12, name: 'P1' } as Point], connections: [],
        drivers: SENSOR_DRIVERS.map((driver) => ({
          ...driver, link_modes: ['rs485'], serial_baud: 19200, bus_address: 7,
        })),
        has_inline_connection: true,
      },
    })
    await field_of(wrapper, 'Название').get('input').setValue('Piezometer')
    await choose_compact_option(wrapper, 'Драйвер датчика', 'Campbell piezometer')
    await field_of(wrapper, 'Пункт').get('select').setValue('12')
    expect(field_of(wrapper, 'Скорость обмена').get('input').element.value).toBe('19200')
    await field_of(wrapper, 'Порт').get('input').setValue('COM7')
    await field_of(wrapper, 'Опрос датчика').get('select').setValue('true')
    await field_of(wrapper, 'Начало опроса').get('input').setValue('01.12.2026 09:00')
    await field_of(wrapper, 'Интервал').get('input').setValue('1,5')
    await field_of(wrapper, 'Единица времени').get('select').setValue('h')
    await submit(wrapper)
    expect(create_connection).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Piezometer', link_mode: 'rs485', bus_address: 7, serial_port: 'COM7',
      config_json: {
        kind: 'sensor',
        sensor_config: {
          observation: 'readTable',
          polling: { start: new Date('2026-12-01T09:00').toISOString(), interval_seconds: 5400 },
        },
      },
    }))
    expect(create_sensor).toHaveBeenCalledWith(expect.objectContaining({ connection: CONNECTION.id }))
  })

  it('requires a point and a connection', async () => {
    const create = vi.spyOn(api, 'create_sensor')
    const wrapper = mount(SensorEditor, {
      props: { sensor: null, points: [], connections: [], drivers: SENSOR_DRIVERS },
    })

    await field_of(wrapper, 'Название').find('input').setValue('Chain')
    await submit(wrapper)

    expect(create).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Выберите пункт')
    expect(wrapper.text()).toContain('Заполните поле «Подключение»')
  })

  it('reports a rejected write instead of claiming success', async () => {
    vi.spyOn(api, 'update_sensor').mockRejectedValue(
      new ApiError(409, 'Duplicate entry for key sensors.name'),
    )
    const wrapper = mount(SensorEditor, {
      props: { sensor: SENSOR, points: [], connections: [], drivers: SENSOR_DRIVERS },
    })

    await submit(wrapper)
    await Promise.resolve()

    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(wrapper.text()).toContain('Данные уже изменились')
  })
})

describe('sequence editor', () => {
  it('shows a stored interval as a value and a unit', () => {
    const wrapper = mount(SequenceEditor, {
      props: { sequence: SEQUENCE, methods: [{ id: 1, name: 'Тахеометры' }] },
    })

    expect(field_of(wrapper, 'Интервал').find('input').element.value).toBe('4')
    expect(field_of(wrapper, 'Единица времени').find('select').element.value).toBe('h')
  })

  it('converts the selected unit to seconds for the period_seconds column', async () => {
    const update = vi.spyOn(api, 'update_cycle_sequence').mockResolvedValue(SEQUENCE)
    const wrapper = mount(SequenceEditor, {
      props: { sequence: SEQUENCE, methods: [{ id: 1, name: 'Тахеометры' }] },
    })

    await field_of(wrapper, 'Интервал').find('input').setValue('30')
    await field_of(wrapper, 'Единица времени').find('select').setValue('min')
    await submit(wrapper)

    expect(update.mock.calls[0]![1].period_seconds).toBe(30 * 60)
  })

  it('accepts fractional hours with a comma and rejects letters', async () => {
    const update = vi.spyOn(api, 'update_cycle_sequence').mockResolvedValue(SEQUENCE)
    const wrapper = mount(SequenceEditor, {
      props: { sequence: SEQUENCE, methods: [{ id: 1, name: 'Тахеометры' }] },
    })
    const interval = field_of(wrapper, 'Интервал').get('input')
    await interval.setValue('abc')
    await submit(wrapper)
    expect(update).not.toHaveBeenCalled()
    await interval.setValue('1,5')
    await submit(wrapper)
    expect(update).toHaveBeenCalledWith(SEQUENCE.id, expect.objectContaining({ period_seconds: 5400 }))
  })

  it('subscribes selected groups when saving a sequence', async () => {
    const update = vi.spyOn(api, 'update_cycle_sequence').mockResolvedValue(SEQUENCE)
    const wrapper = mount(SequenceEditor, {
      props: {
        sequence: SEQUENCE,
        methods: [{ id: 1, name: 'Тахеометры' }],
        groups: [GROUP],
        stations: [{ id: 17, label: 'S1 · TPS' }],
        members: [],
      },
    })

    await submit(wrapper)
    expect(update).not.toHaveBeenCalled()
    await field_of(wrapper, 'Станция').get('select').setValue('17')
    await wrapper.get('input[aria-label="Поиск групп"]').setValue('нет совпадений')
    expect(wrapper.find('input[type="checkbox"][value="3"]').exists()).toBe(false)
    await wrapper.get('input[aria-label="Поиск групп"]').setValue('')
    await wrapper.get('input[type="checkbox"][value="3"]').setValue(true)
    await submit(wrapper)

    expect(update).toHaveBeenCalledWith(SEQUENCE.id, expect.objectContaining({ setup_id: 17, add_ids: [GROUP.id] }))
  })

  it('saves only the masked time of day', async () => {
    const update = vi.spyOn(api, 'update_cycle_sequence').mockResolvedValue(SEQUENCE)
    const wrapper = mount(SequenceEditor, {
      props: { sequence: SEQUENCE, methods: [{ id: 1, name: 'Тахеометры' }] },
    })

    const start = field_of(wrapper, 'Время старта').get('input')
    await start.setValue('')
    expect(start.element.value).toBe('··:··')
    await start.setValue('0930')
    expect(start.element.value).toBe('09:30')
    start.element.setSelectionRange(2, 2)
    await start.trigger('beforeinput', { inputType: 'deleteContentBackward', cancelable: true })
    expect(start.element.value).toBe('0·:30')
    await start.trigger('beforeinput', { inputType: 'insertText', data: '9', cancelable: true })
    expect(start.element.value).toBe('09:30')
    await submit(wrapper)

    expect(update.mock.calls[0]![1]).toMatchObject({
      start_time: '09:30',
    })
  })

  it('refuses an interval longer than the scheduler accepts', async () => {
    const update = vi.spyOn(api, 'update_cycle_sequence')
    const wrapper = mount(SequenceEditor, {
      props: { sequence: SEQUENCE, methods: [{ id: 1, name: 'Тахеометры' }] },
    })

    await field_of(wrapper, 'Интервал').find('input').setValue('15')
    await field_of(wrapper, 'Единица времени').find('select').setValue('h')
    await field_of(wrapper, 'Интервал').find('input').setValue('400')
    await submit(wrapper)

    expect(update).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('не больше 14 дней')
  })

  it('leaves the existing schedule cutoff out of edits', async () => {
    const update = vi.spyOn(api, 'update_cycle_sequence').mockResolvedValue(SEQUENCE)
    const wrapper = mount(SequenceEditor, {
      props: { sequence: { ...SEQUENCE, end_datetime: '2026-12-01T22:00:00' }, methods: [{ id: 1, name: 'Тахеометры' }] },
    })

    await submit(wrapper)

    expect(update.mock.calls[0]![1]).not.toHaveProperty('end_datetime')
  })
})
