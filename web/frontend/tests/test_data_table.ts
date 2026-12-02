/** One DOM serves the desktop table and the mobile card list. */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import DataTable, { type Column } from '@/components/data_table.vue'

const columns: Column[] = [
  { key: 'name', label: 'Название' },
  { key: 'init_northing', label: 'Исходный север, м', numeric: true, precision: 3 },
  { key: 'sigma', label: 'mN, mm', numeric: true, precision: 1 },
]

const rows = [
  { id: 1, name: 'PT1001', init_northing: 6234512.3181, sigma: 0.84 },
  { id: 2, name: 'PT1002', init_northing: 6234520.15, sigma: null },
]

describe('DataTable', () => {
  it('renders one row per record with its columns', () => {
    const table = mount(DataTable, { props: { columns, rows, row_key: 'id' } })

    const body_rows = table.findAll('tbody tr')
    expect(body_rows).toHaveLength(2)
    expect(body_rows[0]!.findAll('td')).toHaveLength(3)
  })

  it('formats numbers to the requested precision', () => {
    const table = mount(DataTable, { props: { columns, rows, row_key: 'id' } })

    const cells = table.findAll('tbody tr')[0]!.findAll('td')
    expect(cells[1]!.text()).toBe('6234512.318')
    expect(cells[2]!.text()).toBe('0.8')
  })

  it('shows a dash instead of an empty numeric cell', () => {
    const table = mount(DataTable, { props: { columns, rows, row_key: 'id' } })

    const cells = table.findAll('tbody tr')[1]!.findAll('td')
    expect(cells[2]!.text()).toBe('—')
  })

  it('carries the column label into every cell, so cards keep their units', () => {
    const table = mount(DataTable, { props: { columns, rows, row_key: 'id' } })

    const labels = table
      .findAll('tbody tr')[0]!
      .findAll('td')
      .map((cell) => cell.attributes('data-label'))

    expect(labels).toEqual(['Название', 'Исходный север, м', 'mN, mm'])
  })

  it('marks the selected row', () => {
    const table = mount(DataTable, {
      props: { columns, rows, row_key: 'id', selected_key: 2 },
    })

    const body_rows = table.findAll('tbody tr')
    expect(body_rows[0]!.classes()).not.toContain('selected')
    expect(body_rows[1]!.classes()).toContain('selected')
  })

  it('reports the clicked row', async () => {
    const table = mount(DataTable, { props: { columns, rows, row_key: 'id' } })

    await table.findAll('tbody tr')[1]!.trigger('click')

    expect(table.emitted('select')?.[0]).toEqual([rows[1]])
  })

  it('explains an empty result instead of showing a bare table', () => {
    const table = mount(DataTable, {
      props: { columns, rows: [], row_key: 'id', empty_message: 'No points' },
    })

    expect(table.find('.empty').text()).toBe('No points')
  })
})
