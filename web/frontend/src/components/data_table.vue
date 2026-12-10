<script setup lang="ts">
/**
 * One dense engineering table on a desktop, a stack of cards on a phone.
 *
 * The same DOM serves both: on a narrow screen CSS turns each row into a card
 * and prefixes every cell with its column label. Units stay in the header on
 * wide screens and travel into the cell labels on narrow ones, so a number is
 * never shown without its unit. Columns marked `card: false` stay on the
 * desktop table only, so a phone card shows what is needed to recognise a row.
 */
export interface Column {
  key: string
  label: string
  /** Right-align and use tabular figures. */
  numeric?: boolean
  /** Decimal places for numeric values. */
  precision?: number
  signed?: boolean
  /** Phone card: `title` heads the card, `false` leaves the field to the editor. */
  card?: 'title' | false
}

const props = defineProps<{
  columns: Column[]
  rows: Record<string, unknown>[]
  row_key: string
  selected_key?: string | number | null
  empty_message?: string
}>()

const emit = defineEmits<{ select: [row: Record<string, unknown>] }>()

function display(row: Record<string, unknown>, column: Column): string {
  const value = row[column.key]
  if (value === null || value === undefined || value === '') {
    return '—'
  }
  if (column.numeric && typeof value === 'number') {
    const formatted = value.toFixed(column.precision ?? 3)
    return column.signed && Number(formatted) > 0 ? `+${formatted}` : formatted
  }
  return String(value)
}

function is_selected(row: Record<string, unknown>): boolean {
  return props.selected_key != null && row[props.row_key] === props.selected_key
}
</script>

<template>
  <div class="table-wrap panel">
    <table>
      <thead>
        <tr>
          <th
            v-for="column in columns"
            :key="column.key"
            :class="{ numeric: column.numeric }"
            scope="col"
          >
            {{ column.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="rows.length === 0">
          <td class="empty" :colspan="columns.length">
            {{ empty_message ?? 'Нет данных' }}
          </td>
        </tr>
        <tr
          v-for="row in rows"
          :key="String(row[row_key])"
          :class="{ selected: is_selected(row) }"
          @click="emit('select', row)"
        >
          <td
            v-for="column in columns"
            :key="column.key"
            :data-label="column.label"
            :class="{
              numeric: column.numeric,
              'card-title': column.card === 'title',
              'card-hidden': column.card === false,
            }"
          >
            <slot :name="`cell-${column.key}`" :row="row" :value="row[column.key]">
              {{ display(row, column) }}
            </slot>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.table-wrap {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
}

th,
td {
  padding: 6px 9px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  white-space: nowrap;
}

th {
  position: sticky;
  top: 0;
  background: #dce9f2;
  color: #20394f;
  border-bottom: 2px solid #b7cbdc;
  font-size: 11px;
  font-weight: 750;
  letter-spacing: .035em;
}

tbody tr:last-child td {
  border-bottom: none;
}

tbody tr:hover td {
  background: var(--surface-alt);
}

tr.selected td {
  background: var(--selection-bg);
}

td.numeric,
th.numeric {
  text-align: right;
  font-family: var(--font-numeric);
  font-variant-numeric: tabular-nums;
}

.empty {
  color: var(--text-muted);
  text-align: center;
}

/* Phone: each row becomes a compact card, label above value, two per line. */
@media (max-width: 820px) {
  .table-wrap {
    border: 1px solid var(--border);
    background: var(--surface);
    overflow-x: visible;
  }

  thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  tbody {
    display: grid;
    gap: 0;
  }

  tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 12px;
    padding: 10px 12px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }

  tr.selected {
    border-color: var(--accent);
    box-shadow: inset 3px 0 0 var(--accent);
  }

  tbody tr:hover td,
  tr.selected td {
    background: transparent;
  }

  td {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding: 0;
    border-bottom: none;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  td.numeric {
    text-align: left;
  }

  td::before {
    content: attr(data-label);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 11px;
    line-height: 1.3;
  }

  td.card-title {
    grid-column: 1 / -1;
    font-size: 15px;
    font-weight: 600;
  }

  td.card-title::before {
    display: none;
  }

  td.card-hidden {
    display: none;
  }

  td.empty {
    grid-column: 1 / -1;
    text-align: center;
  }

  td.empty::before {
    display: none;
  }
}

/* Two-column card grid on a wide phone in landscape. */
@media (min-width: 560px) and (max-width: 820px) {
  tr {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
