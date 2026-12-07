/**
 * Composition and order of the navigation, as fixed by the migration plan.
 *
 * This is the single source of truth: the router, the sidebar and the mobile
 * bottom bar are all built from it. Adding, removing or reordering an entry is a
 * change of contract and must be made together with the plan table and both
 * interface mockups.
 *
 * The DATA group is deliberately absent, and no quarantined screen (Analyzer,
 * Adjustment, Network Design, Field Test, Signal Scan, Abriss) appears here.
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
  { name: 'connections', path: '/connections', label: 'Тахеометры', group: 'SETUP' },
  { name: 'sensors', path: '/sensors', label: 'Датчики', group: 'SETUP' },
  { name: 'points', path: '/points', label: 'Пункты', group: 'SETUP' },
  { name: 'groups', path: '/groups', label: 'Группы', group: 'SETUP' },
  { name: 'schedule', path: '/schedule', label: 'Расписание', group: 'SETUP' },
  { name: 'measure', path: '/measure', label: 'Цикл', group: 'FIELD' },
] as const

export const NAV_GROUPS: readonly NavGroup[] = ['SETUP', 'FIELD'] as const

export function get_items_in_group(group: NavGroup): readonly NavItem[] {
  return NAVIGATION.filter((item) => item.group === group)
}
