<script setup lang="ts">
/**
 * Creates or edits a sensor: a named source of readings, bound to one point and
 * one connection.
 */
import { computed, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import { format_channel_label, format_connection_label } from '@/domain/operator_text'
import type { Connection, Point, Sensor, SensorDriver, SensorWrite } from '@/api/types'
import ConnectionEditor from '@/components/connection_editor.vue'
import SensorPollingFields from '@/components/sensor_polling_fields.vue'
import { apply_sensor_polling, build_sensor_polling_draft } from '@/domain/sensor_polling'
import SensorTypePicker from '@/components/sensor_type_picker.vue'
import EditorPanel from '@/components/editor_panel.vue'
import { use_draft_fields } from '@/composables/use_draft_fields'

const props = defineProps<{
  sensor: Sensor | null
  points: Point[]
  connections: Connection[]
  drivers: SensorDriver[]
  has_inline_connection?: boolean
}>()
const emit = defineEmits<{ saved: [sensor: Sensor]; cancelled: [] }>()

function _build_draft(sensor: Sensor | null): Record<string, string> {
  if (sensor === null) {
    return {
      name: '',
      point: '',
      connection: '',
      driver_key: '',
      observation: '',
    }
  }
  return {
    name: sensor.name,
    point: String(sensor.point),
    connection: String(sensor.connection),
    driver_key: sensor.driver_key ?? '',
    observation: '',
  }
}

const draft = ref(_build_draft(props.sensor))
const fields = use_draft_fields(draft)
const failure = ref('')
const polling = ref(build_sensor_polling_draft(_build_sensor_config()))
const polling_error = ref('')
const is_saving = ref(false)
const panel = ref<InstanceType<typeof EditorPanel> | null>(null)
defineExpose({ request_cancel: () => panel.value?.request_cancel() })

const is_creating = computed(() => props.sensor === null)
const selected_driver = computed(() =>
  props.drivers.find((driver) => driver.key === draft.value.driver_key) ?? null,
)

const added_connection = ref<Connection | null>(null)
const compatible_connections = computed(() =>
  [...props.connections, ...(added_connection.value && !props.connections.some((row) => row.id === added_connection.value?.id) ? [added_connection.value] : [])].filter((connection) =>
    !selected_driver.value?.link_modes || selected_driver.value.link_modes.includes(
      connection.link_mode === 'serial' ? 'rs232' : connection.link_mode,
    ) || connection.id === props.sensor?.connection,
  ),
)

watch(compatible_connections, (connections) => {
  if (!connections.some((connection) => String(connection.id) === draft.value.connection)) {
    draft.value.connection = ''
  }
})

const readings = computed(() => selected_driver.value?.readings?.[draft.value.observation] ?? {})

watch(
  [selected_driver, () => props.sensor?.id],
  () => {
    const driver = selected_driver.value
    if (!driver) {
      draft.value.observation = ''
      return
    }
    if (!driver.observations.includes(draft.value.observation)) {
      draft.value.observation = driver.default_observation ?? driver.observations[0] ?? ''
    }
  },
  { immediate: true },
)

watch(
  () => props.sensor?.id ?? null,
  () => {
    draft.value = _build_draft(props.sensor)
    polling.value = build_sensor_polling_draft(_build_sensor_config())
    fields.clear()
    failure.value = ''
  },
)

const connection_editor = ref<InstanceType<typeof ConnectionEditor> | null>(null)
const create_connection = computed(() => props.has_inline_connection && is_creating.value && !draft.value.connection && !!selected_driver.value)

function _build_sensor_config(): Record<string, unknown> {
  const connection = props.sensor
    ? props.connections.find((item) => item.id === props.sensor?.connection)
    : null
  const raw_config = connection?.config_json?.sensor_config
  const config: Record<string, unknown> =
    props.sensor?.driver_key === draft.value.driver_key
      && raw_config !== null
      && typeof raw_config === 'object'
      && !Array.isArray(raw_config)
      ? Object.fromEntries(Object.entries(raw_config))
      : {}
  if (draft.value.observation) config.observation = draft.value.observation
  return config
}

function _build_payload(): SensorWrite | null {
  fields.clear()

  const body: SensorWrite = {
    name: fields.require_text('name', 'Название'),
    cols_per_obs: props.sensor?.cols_per_obs ?? (Object.keys(readings.value).length || 1),
    point: fields.require_integer('point', 'Пункт'),
    connection: create_connection.value ? 0 : fields.require_integer('connection', 'Подключение'),
    driver_key: fields.require_text('driver_key', 'Тип датчика'),
  }

  return fields.is_valid() ? body : null
}

async function confirm(): Promise<void> {
  failure.value = ''
  const body = _build_payload()
  const new_connection = create_connection.value ? connection_editor.value?._build_payload() : null
  if (!body || (create_connection.value && !new_connection)) return
  const config = _build_sensor_config()
  polling_error.value = apply_sensor_polling(config, polling.value)
  if (polling_error.value) return
  is_saving.value = true
  try {
    const connection = props.connections.find((item) => item.id === body.connection)
    if (new_connection) {
      const created = await api.create_connection({
        ...new_connection,
        config_json: { kind: 'sensor', sensor_config: { ...new_connection.config_json?.sensor_config as object, ...config } },
      })
      body.connection = created.id
      added_connection.value = created
      draft.value.connection = String(created.id)
    } else if (connection) {
      await api.update_connection(connection.id, {
        config_json: {
          ...(connection.config_json ?? {}),
          kind: 'sensor',
          sensor_config: config,
        },
      })
    }
    const names = Object.keys(readings.value)
    emit('saved', props.sensor === null
      ? await api.create_sensor(names.length ? { ...body, channel_names: names } : body)
      : await api.update_sensor(props.sensor.id, body))
  } catch (cause) {
    failure.value =
      cause instanceof ApiError ? cause.message : 'Нет связи с системой. Повторите попытку.'
  } finally {
    is_saving.value = false
  }
}
</script>

<template>
  <EditorPanel
    ref="panel"
    :title="is_creating ? 'Добавить прибор' : sensor!.name"
    :failure="failure"
    :is_saving="is_saving"
    @confirm="confirm"
    @cancel="emit('cancelled')"
  >
    <label class="wide">
      <span class="field-label">Название</span>
      <input v-model="draft.name" maxlength="45" />
      <small v-if="fields.problems.value.name" class="problem">
        {{ fields.problems.value.name }}
      </small>
    </label>

    <SensorTypePicker v-model="draft.driver_key" :drivers="drivers">
      <small v-if="fields.problems.value.driver_key" class="problem">{{ fields.problems.value.driver_key }}</small>
    </SensorTypePicker>

    <label v-if="selected_driver?.observations.length" class="wide">
      <span class="field-label">Измеряемая величина</span>
      <select v-model="draft.observation">
        <option v-for="observation in selected_driver.observations" :key="observation" :value="observation">
          {{ format_channel_label(observation) }}
        </option>
      </select>
    </label>

    <label class="wide">
      <span class="field-label">Пункт</span>
      <select v-model="draft.point">
        <option value="">Выберите пункт</option>
        <option v-for="point in points" :key="point.id" :value="String(point.id)">
          {{ point.name }}
        </option>
      </select>
      <small v-if="fields.problems.value.point" class="problem">
        {{ fields.problems.value.point }}
      </small>
    </label>

    <label v-if="!has_inline_connection || (selected_driver && compatible_connections.length)" class="wide">
      <span class="field-label">Подключение прибора</span>
      <select v-model="draft.connection">
        <option value="">{{ has_inline_connection ? 'Создать подключение' : 'Выберите подключение' }}</option>
        <option
          v-for="connection in compatible_connections"
          :key="connection.id"
          :value="String(connection.id)"
        >
          {{ connection.name }} · {{ connection.serial_port || [connection.tcp_host, connection.tcp_port].filter(Boolean).join(':') || format_connection_label(connection.link_mode) }}
        </option>
      </select>
      <small v-if="fields.problems.value.connection" class="problem">
        {{ fields.problems.value.connection }}
      </small>
    </label>


    <ConnectionEditor v-if="create_connection" :key="selected_driver?.key" ref="connection_editor"
                      class="wide" :connection="null" kind="sensor" embedded
                      :default_name="draft.name" :driver="selected_driver" :link_modes="selected_driver?.link_modes" />

    <dl v-if="selected_driver" class="wide sensor-readings">
      <dt>Показания</dt>
      <dd v-if="Object.keys(readings).length">
        {{ Object.entries(readings).map(([name, unit]) => [format_channel_label(name), unit].filter(Boolean).join(' · ')).join(', ') }}
      </dd>
      <dd v-else>Определяются при чтении датчика</dd>
    </dl>
    <SensorPollingFields v-if="selected_driver" v-model="polling" :error="polling_error" />
  </EditorPanel>
</template>

<style scoped>
.sensor-readings { margin: 0; }
.sensor-readings dt { color: var(--text-secondary); font-size: 12px; }
.sensor-readings dd { margin: 2px 0 8px; }
</style>
