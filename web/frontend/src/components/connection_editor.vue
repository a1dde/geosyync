<script setup lang="ts">
/**
 * Creates or edits an instrument connection.
 *
 * The link mode decides which fields matter, exactly as in the desktop client:
 * a bus address belongs to RS-485, a host and port to TCP. Fields that do not
 * apply are sent as null rather than left at a stale value, because `tcp_port`
 * is unique across connections and a leftover port blocks another link.
 */
import { computed, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import type { Connection, ConnectionWrite, SensorDriver } from '@/api/types'
import EditorPanel from '@/components/editor_panel.vue'
import { use_draft_fields } from '@/composables/use_draft_fields'
import { format_channel_label } from '@/domain/operator_text'
import { use_instrument_action } from '@/composables/use_instrument_action'

const props = defineProps<{ connection: Connection | null; kind?: 'tps' | 'sensor'; link_modes?: string[]; embedded?: boolean; default_name?: string; driver?: SensorDriver | null }>()
const emit = defineEmits<{ saved: [connection: Connection]; cancelled: [] }>()

/** The three modes the desktop client offers, with its labels. */
const LINK_MODES = [
  ['rs232', 'RS-232'],
  ['rs485', 'Шина RS-485'],
  ['tcp', 'Сетевое подключение'],
] as const

function _build_draft(connection: Connection | null): Record<string, string> {
  if (connection === null) {
    return {
      name: '',
      link_mode: props.link_modes?.[0] ?? 'rs232',
      serial_port: '',
      baud: String(props.driver?.serial_baud ?? 9600),
      bus_address: String(props.driver?.bus_address ?? ''),
      tcp_host: '',
      tcp_port: '',
      enabled: '1',
    }
  }
  return {
    name: connection.name,
    link_mode: connection.link_mode,
    serial_port: connection.serial_port ?? '',
    baud: String(connection.baud),
    bus_address: connection.bus_address === null ? '' : String(connection.bus_address),
    tcp_host: connection.tcp_host ?? '',
    tcp_port: connection.tcp_port === null ? '' : String(connection.tcp_port),
    enabled: String(connection.enabled),
  }
}

function _build_campbell_draft(): Record<string, string> {
  const defaults = props.driver?.campbell
  if (!defaults) return {}
  const config = props.connection?.config_json?.sensor_config as { campbell?: typeof defaults } | undefined
  const stored = config?.campbell ?? config as typeof defaults | undefined
  return {
    table: stored?.table ?? defaults.table,
    node: String(stored?.pakbus_dest_node ?? defaults.pakbus_dest_node),
    ...Object.fromEntries(Object.entries(defaults.fields).map(([name, field]) =>
      [`column_${name}`, stored?.fields?.[name]?.column ?? field.column],
    )),
  }
}

const draft = ref({ ..._build_draft(props.connection), ..._build_campbell_draft() })
const fields = use_draft_fields(draft)
const failure = ref('')
const is_saving = ref(false)
const panel = ref<InstanceType<typeof EditorPanel> | null>(null)
const saved_draft = ref(JSON.stringify(draft.value))
const is_dirty = computed(() => JSON.stringify(draft.value) !== saved_draft.value)
const { is_running: is_instrument_action_running, run: run_instrument_action } = use_instrument_action()

const link_modes = computed(() =>
  LINK_MODES.filter(([mode]) => !props.link_modes || props.link_modes.includes(mode) || draft.value.link_mode === mode),
)
const is_creating = computed(() => props.connection === null)
const is_bus = computed(() => draft.value.link_mode === 'rs485')
const is_tcp = computed(() => draft.value.link_mode === 'tcp')

watch(
  () => props.connection?.id ?? null,
  () => {
    draft.value = { ..._build_draft(props.connection), ..._build_campbell_draft() }
    saved_draft.value = JSON.stringify(draft.value)
    fields.clear()
    failure.value = ''
  },
)

function _build_payload(): ConnectionWrite | null {
  fields.clear()

  const body: ConnectionWrite = {
    name: props.embedded ? (props.default_name ?? '').trim() : fields.require_text('name', 'Название'),
    link_mode: fields.require_text('link_mode', 'Способ подключения'),
    serial_port: is_tcp.value ? fields.optional_text('serial_port') : fields.require_text('serial_port', 'Порт'),
    baud: fields.require_integer('baud', 'Скорость обмена'),
    bus_address: is_bus.value ? fields.optional_integer('bus_address', 'Адрес на шине') : null,
    tcp_host: is_tcp.value ? fields.require_text('tcp_host', 'Адрес прибора') : null,
    tcp_port: is_tcp.value ? fields.require_integer('tcp_port', 'Сетевой порт') : null,
    enabled: fields.require_integer('enabled', 'Состояние'),
    config_json: props.kind ? { ...props.connection?.config_json, kind: props.kind } : props.connection?.config_json ?? null,
  }

  if (is_tcp.value && body.tcp_port !== null && (body.tcp_port < 1 || body.tcp_port > 65535)
      && !fields.problems.value.tcp_port) {
    fields.problems.value.tcp_port = 'Укажите порт от 1 до 65535.'
  }
  const defaults = props.driver?.campbell
  if (defaults) {
    const table = fields.require_text('table', 'Таблица Campbell')
    const pakbus_dest_node = fields.require_integer('node', 'Адрес PakBus')
    if (!fields.problems.value.node && (pakbus_dest_node < 1 || pakbus_dest_node > 4094)) {
      fields.problems.value.node = 'Укажите адрес PakBus от 1 до 4094.'
    }
    const config = body.config_json?.sensor_config as Record<string, unknown> | undefined
    const previous = config?.campbell as Record<string, unknown> | undefined
    body.config_json = {
      ...body.config_json,
      sensor_config: {
        ...config,
        campbell: {
          ...previous,
          table,
          pakbus_dest_node: pakbus_dest_node,
          fields: Object.fromEntries(Object.entries(defaults.fields).map(([name, field]) =>
            [name, { ...field, column: fields.require_text(`column_${name}`, name) }],
          )),
        },
      },
    }
  }
  if (is_bus.value && props.driver?.bus_address != null &&
      (body.bus_address == null || body.bus_address < 1 || body.bus_address > 247)) {
    fields.problems.value.bus_address = 'Укажите адрес Modbus от 1 до 247.'
  }
  return fields.is_valid() ? body : null
}

defineExpose({
  _build_payload,
  is_instrument_action_running,
  request_cancel: () => panel.value?.request_cancel(),
})

async function confirm(): Promise<void> {
  failure.value = ''
  const body = _build_payload()
  if (body === null) {
    return
  }
  is_saving.value = true
  try {
    const connection = props.connection === null
      ? await api.create_connection(body)
      : await api.update_connection(props.connection.id, body)
    saved_draft.value = JSON.stringify(draft.value)
    emit('saved', connection)
  } catch (cause) {
    failure.value =
      cause instanceof ApiError ? cause.message : 'Нет связи с системой. Повторите попытку.'
  } finally {
    is_saving.value = false
  }
}

/** Ports found by the last auto-detect, when more than one answered. */
const detected_ports = ref<string[]>([])
const detect_message = ref('')

function use_detected_port(port: string, baud: number): void {
  draft.value.serial_port = port
  draft.value.baud = String(baud)
  if (draft.value.link_mode === 'tcp') {
    draft.value.link_mode = 'rs232'
  }
  detected_ports.value = []
  detect_message.value = `Тахеометр найден: ${port}, ${baud} бод. Подтвердите сохранение.`
}

/**
 * Finds the total station on the field box's serial ports with the same
 * read-only identity ping as the desktop Detect. Ports of other sensors are
 * excluded by the backend. Fills the form; nothing is saved until Confirm.
 */
async function autodetect_tps(): Promise<void> {
  detected_ports.value = []
  detect_message.value = 'Ищем тахеометр на портах… поиск может занять до минуты'
  const preferred = Number.parseInt(draft.value.baud, 10)
  try {
    const result = await run_instrument_action(() =>
      api.autodetect_tps(Number.isFinite(preferred) && preferred > 0 ? preferred : 115200),
    )
    if (!result) {
      detect_message.value = 'Дождитесь окончания операции с прибором.'
      return
    }
    if (result.ports.length === 0 || result.baud === null) {
      const tried = result.tried_ports.length ? result.tried_ports.join(', ') : 'нет'
      detect_message.value = `Тахеометр не ответил. Проверьте питание, кабель и режим связи прибора. Проверены порты: ${tried}.`
      return
    }
    if (result.ports.length === 1) {
      use_detected_port(result.ports[0]!, result.baud)
      return
    }
    detected_ports.value = result.ports
    detect_message.value = `Найдено несколько тахеометров. Выберите порт.`
    detected_baud.value = result.baud
  } catch (cause) {
    detect_message.value = cause instanceof ApiError ? cause.message : 'Не удалось найти тахеометр.'
  }
}

const detected_baud = ref(115200)

</script>

<template>
  <component
    :is="embedded ? 'div' : EditorPanel"
    ref="panel"
    v-bind="embedded ? { class: 'embedded-connection' } : {}"
    :title="is_creating ? 'Новое подключение' : connection!.name"
    :failure="failure"
    :is_saving="is_saving"
    :is_busy="is_instrument_action_running"
    :is_dirty="is_dirty"
    @confirm="confirm"
    @cancel="emit('cancelled')"
  >
    <label v-if="!embedded" class="wide">
      <span class="field-label">Название</span>
      <input v-model="draft.name" maxlength="64" />
      <small v-if="fields.problems.value.name" class="problem">
        {{ fields.problems.value.name }}
      </small>
    </label>

    <div class="connection-row wide">
      <label>
        <span class="field-label">Способ подключения</span>
        <select v-model="draft.link_mode">
          <option v-for="[value, label] in link_modes" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label v-if="!embedded">
        <span class="field-label">Состояние</span>
        <select v-model="draft.enabled">
          <option value="1">Включено</option>
          <option value="0">Выключено</option>
        </select>
      </label>
    </div>

    <div v-if="is_tcp" class="connection-row wide network-fields">
      <label>
        <span class="field-label">Адрес прибора</span>
        <input v-model="draft.tcp_host" maxlength="128" />
        <small v-if="fields.problems.value.tcp_host" class="problem">{{ fields.problems.value.tcp_host }}</small>
      </label>
      <label>
        <span class="field-label">Сетевой порт</span>
        <input v-model="draft.tcp_port" class="numeric" inputmode="numeric" />
        <small v-if="fields.problems.value.tcp_port" class="problem">{{ fields.problems.value.tcp_port }}</small>
      </label>
    </div>
    <div v-else class="connection-row wide serial-fields" :class="{ 'bus-fields': is_bus }">
      <label>
        <span class="field-label">Порт</span>
        <input v-model="draft.serial_port" maxlength="32" />
        <small v-if="fields.problems.value.serial_port" class="problem">{{ fields.problems.value.serial_port }}</small>
      </label>
      <label>
        <span class="field-label">Скорость обмена</span>
        <input v-model="draft.baud" class="numeric" inputmode="numeric" />
        <small v-if="fields.problems.value.baud" class="problem">{{ fields.problems.value.baud }}</small>
      </label>
      <label v-if="is_bus">
        <span class="field-label">Адрес на шине</span>
        <input v-model="draft.bus_address" class="numeric" inputmode="numeric" />
        <small v-if="fields.problems.value.bus_address" class="problem">{{ fields.problems.value.bus_address }}</small>
      </label>
    </div>

    <div v-if="!is_tcp && kind !== 'sensor'" class="wide autodetect">
      <button
        class="btn"
        type="button"
        :disabled="is_instrument_action_running"
        @click="autodetect_tps"
      >
        {{ is_instrument_action_running && detect_message.startsWith('Ищем') ? 'Ищем прибор…' : 'Найти тахеометр' }}
      </button>
      <div v-if="detected_ports.length" class="button-row">
        <button
          v-for="port in detected_ports"
          :key="port"
          class="btn"
          type="button"
          @click="use_detected_port(port, detected_baud)"
        >
          {{ port }}
        </button>
      </div>
      <small v-if="detect_message" class="hint" role="status">{{ detect_message }}</small>
    </div>



    <template v-if="driver?.campbell">
      <label>
        <span class="field-label">Таблица Campbell</span>
        <input v-model="draft.table" />
        <small v-if="fields.problems.value.table" class="problem">{{ fields.problems.value.table }}</small>
      </label>
      <label>
        <span class="field-label">Адрес PakBus</span>
        <input v-model="draft.node" inputmode="numeric" />
        <small v-if="fields.problems.value.node" class="problem">{{ fields.problems.value.node }}</small>
      </label>
      <label v-for="(_, name) in driver.campbell.fields" :key="name">
        <span class="field-label">Столбец · {{ format_channel_label(name) }}</span>
        <input v-model="draft[`column_${name}`]" />
        <small v-if="fields.problems.value[`column_${name}`]" class="problem">{{ fields.problems.value[`column_${name}`] }}</small>
      </label>
    </template>

  </component>
</template>

<style scoped>
.embedded-connection { display: grid; gap: 10px; }
.connection-row {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 8px;
  align-items: start;
}
.connection-row > label { min-inline-size: 0; }
.connection-row > :only-child { grid-column: 1 / -1; }
.network-fields { grid-template-columns: minmax(0, 1fr) minmax(7ch, 14ch); }
.serial-fields { grid-template-columns: repeat(auto-fit, minmax(min(88px, 100%), 1fr)); max-width: 32ch; }
.serial-fields.bus-fields { max-width: 48ch; }
.autodetect { display: grid; justify-items: start; gap: 6px; }
.autodetect .hint { display: block; }
</style>
