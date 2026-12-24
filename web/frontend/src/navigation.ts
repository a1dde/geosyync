/**
 * Field_Node mobile navigation. Every operational section is a dedicated route;
 * connection credentials and station state live outside route components.
 */
export type NavGroup = 'SETUP' | 'FIELD'
export interface NavItem {
  readonly name: string
  readonly path: string
  readonly label: string
  readonly group: NavGroup
}
export const NAVIGATION: readonly NavItem[] = [
  { name: 'field_node', path: '/field-node', label: 'Узел', group: 'SETUP' },
  { name: 'readiness', path: '/readiness', label: 'Подготовка станции', group: 'SETUP' },
  { name: 'station_config', path: '/station-config', label: 'Параметры', group: 'SETUP' },
  { name: 'connection_config', path: '/connection', label: 'Связь', group: 'SETUP' },
  { name: 'wifi', path: '/wifi', label: 'Wi-Fi', group: 'SETUP' },
  { name: 'connections', path: '/connections', label: 'Тахеометры', group: 'SETUP' },
  { name: 'sensors', path: '/sensors', label: 'Датчики', group: 'SETUP' },
  { name: 'points', path: '/points', label: 'Пункты', group: 'SETUP' },
  { name: 'setups', path: '/setups', label: 'Стояния', group: 'SETUP' },
  { name: 'schedule', path: '/schedule', label: 'Циклы', group: 'SETUP' },
  { name: 'operations', path: '/operations', label: 'Операции', group: 'FIELD' },
  { name: 'data', path: '/data', label: 'Данные', group: 'FIELD' },
  { name: 'output', path: '/output', label: 'Вывод', group: 'FIELD' },
] as const
export const NAV_GROUPS: readonly NavGroup[] = ['SETUP', 'FIELD'] as const
export function get_items_in_group(group: NavGroup): readonly NavItem[] {
  return NAVIGATION.filter((item) => item.group === group)
}
