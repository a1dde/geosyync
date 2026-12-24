/**
 * The navigation contract. These tests fail if the composition or the order of
 * the tabs drifts from the supported application layout.
 */
import { describe, expect, it } from 'vitest'

import { NAVIGATION, NAV_GROUPS, get_items_in_group } from '@/navigation'
import { routes } from '@/router'

const EXPECTED_ORDER = [
  'Узел', 'Подготовка станции', 'Параметры', 'Связь', 'Wi-Fi', 'Тахеометры', 'Датчики',
  'Пункты', 'Стояния', 'Циклы', 'Операции', 'Данные', 'Вывод',
] as const

const QUARANTINED = [
  'analyzer',
  'charts',
  'adjustment',
  'network design',
  'field test',
  'signal scan',
  'abriss',
  'ipi',
  'import',
  'monitor',
] as const

describe('navigation', () => {
  it('keeps the supported tabs in order', () => {
    expect(NAVIGATION.map((item) => item.label)).toEqual([...EXPECTED_ORDER])
  })

  it('assigns the tabs to the SETUP and FIELD groups only', () => {
    expect(NAV_GROUPS).toEqual(['SETUP', 'FIELD'])
    expect(get_items_in_group('SETUP').map((item) => item.label)).toEqual([
      'Узел', 'Подготовка станции', 'Параметры', 'Связь', 'Wi-Fi', 'Тахеометры', 'Датчики',
      'Пункты', 'Стояния', 'Циклы',
    ])
    expect(get_items_in_group('FIELD').map((item) => item.label)).toEqual(['Операции', 'Данные', 'Вывод'])
  })

  it('groups the tabs in the sidebar without changing their order', () => {
    const flattened = [...get_items_in_group('SETUP'), ...get_items_in_group('FIELD')]

    expect(flattened.map((item) => item.label)).toEqual([...EXPECTED_ORDER])
  })

  it('exposes no quarantined screen', () => {
    const surface = NAVIGATION.map((item) =>
      `${item.name} ${item.label} ${item.path}`.toLowerCase(),
    ).join(' ')

    for (const forbidden of QUARANTINED) {
      expect(surface).not.toContain(forbidden)
    }
  })

  it('routes every tab and nothing besides', () => {
    const named = routes.filter((route) => route.name)

    expect(named.map((route) => route.name)).toEqual(
      NAVIGATION.map((item) => item.name),
    )
    expect(named.map((route) => route.path)).toEqual(
      NAVIGATION.map((item) => item.path),
    )
  })

  it('opens on the first tab', () => {
    const root = routes.find((route) => route.path === '/')

    expect(root?.redirect).toBe(
      NAVIGATION[0]!.path,
    )
  })

  it('redirects old object and station URLs to Field_Node', () => {
    expect(routes.find((route) => route.path === '/projects')?.redirect).toBe('/field-node')
    expect(routes.find((route) => route.path === '/station')?.redirect).toBe('/field-node')
  })
})
