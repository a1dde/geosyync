import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { station_connected, station_connection } from '@/api/station_session'
import StationConfigView from '@/views/station_config_view.vue'

const mocks = vi.hoisted(() => ({
  read_station_config_section: vi.fn(),
  read_station_device_drivers: vi.fn(),
  patch_station_config: vi.fn(),
}))

vi.mock('vue-router', () => ({ useRoute: () => ({ fullPath: '/sensors' }) }))
vi.mock('@/api/station_client', async (import_original) => {
  const actual = await import_original<typeof import('@/api/station_client')>()
  return { ...actual, ...mocks }
})

describe('station config driver enum editor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    station_connected.value = true
    station_connection.value = { base_url: 'http://127.0.0.1:8766', token: 'test-token' }
    mocks.read_station_config_section.mockResolvedValue([{
      id: 'sensor-01', kind: 'sensor', name: 'Sensor 01', enabled: false,
      driver: 'inclinometer/nivel210', connection: { type: 'serial', serial_port: '/dev/ttyUSB0', baud: 9600 },
    }])
    mocks.read_station_device_drivers.mockResolvedValue([
      { key: 'inclinometer/nivel210', name: 'Leica Nivel210', device_kind: 'sensor', sensor_type: 'inclinometer', description: 'Nivel', observations: [], link_modes: ['rs232'], descriptor_available: true },
      { key: 'geotech/izmerkon_dh33', name: 'Izmerkon DH33', device_kind: 'sensor', sensor_type: 'piezometer', description: 'DH33', observations: [], link_modes: ['rs232'], descriptor_available: true },
      { key: 'geocom', name: 'GeoCOM', device_kind: 'tps', sensor_type: 'totalstation', description: 'TPS', observations: [], link_modes: ['rs232', 'tcp'], descriptor_available: true },
    ])
    mocks.patch_station_config.mockResolvedValue({ updated: true })
  })

  it('loads the device driver registry while opening the PATCH editor', async () => {
    const wrapper = mount(StationConfigView, {
      props: { section: 'devices', title: 'Датчики', device_kind: 'sensor' },
    })
    await flushPromises()

    expect(mocks.read_station_device_drivers).toHaveBeenCalled()
    await wrapper.find('button[aria-label="Поле конфигурации"]').trigger('click')
    await flushPromises()
    const driver_field = document.body.querySelectorAll('[role="option"]')
    const driver_option = Array.from(driver_field).find((item) => item.textContent?.includes('Драйвер')) as HTMLButtonElement
    expect(driver_option).toBeTruthy()
    driver_option.click()
    await flushPromises()

    await wrapper.find('button[aria-label="Драйвер устройства"]').trigger('click')
    await flushPromises()
    const options = Array.from(document.body.querySelectorAll('[role="option"]'))
    const chosen = options.find((item) => item.textContent?.includes('Izmerkon DH33')) as HTMLButtonElement
    expect(chosen).toBeTruthy()
    chosen.click()
    await flushPromises()
    const stage = wrapper.findAll('.config-editor button').find(button => button.text() === 'Добавить поле в пакет')
    expect(stage).toBeDefined()
    await stage!.trigger('click')
    expect(mocks.patch_station_config).not.toHaveBeenCalled()
    await wrapper.find('.config-editor .btn-primary').trigger('click')
    await flushPromises()

    expect(mocks.patch_station_config).toHaveBeenCalledWith(
      station_connection.value,
      'devices',
      { driver: 'geotech/izmerkon_dh33' },
      'sensor-01',
    )
    wrapper.unmount()
  })
})

describe('Kolida KTS-591 manual control', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    station_connected.value = true
    station_connection.value = { base_url: 'http://127.0.0.1:8766', token: 'test-token' }
    mocks.read_station_config_section.mockResolvedValue([{
      id: 'kolida-01', kind: 'tps', name: 'Kolida KTS-591', enabled: true,
      driver: 'kolida_kts591', options: { protocol_profile: 'kolida_kts591', kolida_serial: '168726', auto_activate: false },
    }])
    mocks.read_station_device_drivers.mockResolvedValue([{
      key: 'kolida_kts591', name: 'Kolida KTS-591', device_kind: 'tps', sensor_type: 'totalstation',
      description: 'KTS-591', observations: [], link_modes: ['rs232'], descriptor_available: true,
      capabilities: { supports_activation: false, supports_auto_activation: false, supports_aiming: true, supports_parking: true },
    }])
  })

  it('shows the remote and parking controls for Kolida in the tachymeter config tab', async () => {
    const wrapper = mount(StationConfigView, {
      props: { section: 'devices', title: 'Тахеометры', device_kind: 'tps' },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.text()).toContain('Ручное управление')
    expect(wrapper.text()).toContain('Парковка')
    expect(wrapper.text()).toContain('Предпочтение сохраняется, но текущий драйвер не выполняет автоматическую активацию.')

    await wrapper.find('.tps-config-controls .btn-primary').trigger('click')
    await flushPromises()
    const modal = document.body.querySelector('[role="dialog"][aria-label="Ручное управление тахеометром"]')
    expect(modal).toBeTruthy()
    const move = modal?.querySelector('button[aria-label="Поворот влево"]') as HTMLButtonElement | null
    expect(move?.disabled).toBe(false)
    const park = modal?.querySelector('.tps-park-button') as HTMLButtonElement | null
    expect(park?.disabled).toBe(false)

    wrapper.unmount()
  })
})
