<script setup lang="ts">
/** Creates or renames a point group. A group is a name; membership lives apart. */
import { computed, ref, watch } from 'vue'

import { ApiError, api } from '@/api/client'
import EditorPanel from '@/components/editor_panel.vue'
import { use_draft_fields } from '@/composables/use_draft_fields'
import type { Group, Point } from '@/api/types'

const props = withDefaults(defineProps<{ group: Group | null; points?: Point[]; members?: Point[] }>(), {
  points: () => [],
  members: () => [],
})
const emit = defineEmits<{ saved: [group: Group]; cancelled: [] }>()

const draft = ref<Record<string, string>>({ name: props.group?.name ?? '' })
const fields = use_draft_fields(draft)
const failure = ref('')
const is_saving = ref(false)
const subscribed = ref<number[]>([])
const filter = ref('')

const is_creating = computed(() => props.group === null)
const is_dirty = computed(() => draft.value.name !== (props.group?.name ?? '')
  || subscribed.value.length !== props.members.length
  || props.members.some((point) => !subscribed.value.includes(point.id)))

watch(
  [
    () => props.group?.id ?? null,
    () => props.group?.name ?? '',
    () => props.members.map((point) => point.id).join(','),
  ],
  () => {
    draft.value = { name: props.group?.name ?? '' }
    subscribed.value = [...new Set(props.members.map((point) => point.id))]
    filter.value = ''
    fields.clear()
    failure.value = ''
  },
  { immediate: true },
)

const visible_points = computed(() => {
  const known = new Map([...props.points, ...props.members].map((point) => [point.id, point]))
  const search = filter.value.trim().toLowerCase()
  return [...known.values()].filter((point) => point.name.toLowerCase().includes(search))
})

async function confirm(): Promise<void> {
  failure.value = ''
  fields.clear()
  const name = fields.require_text('name', 'Название')
  if (!fields.is_valid()) {
    return
  }

  is_saving.value = true
  try {
    const before = new Set(props.members.map((point) => point.id))
    const after = new Set(subscribed.value)
    const add = [...after].filter((record_id) => !before.has(record_id))
    const remove = [...before].filter((record_id) => !after.has(record_id))
    const body = { name, ...(add.length ? { add_ids: add } : {}), ...(remove.length ? { remove_ids: remove } : {}) }
    const group = props.group === null
      ? await api.create_group(body)
      : await api.update_group(props.group.id, body)
    emit('saved', group)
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
    :title="is_creating ? 'Новая группа' : group!.name"
    :failure="failure"
    :is_saving="is_saving"
    :is_dirty="is_dirty"
    :columns="1"
    @confirm="confirm"
    @cancel="emit('cancelled')"
  >
    <label>
      <span class="field-label">Название</span>
      <input v-model="draft.name" maxlength="45" />
      <small v-if="fields.problems.value.name" class="problem">
        {{ fields.problems.value.name }}
      </small>
    </label>

    <fieldset class="membership" v-if="points.length || members.length">
      <legend>Пункты группы · {{ subscribed.length }}</legend>
      <input v-model="filter" type="search" placeholder="Название пункта" aria-label="Поиск пунктов" />
      <ul class="member-list">
        <li v-for="point in visible_points" :key="point.id">
          <label class="member-check">
            <input v-model="subscribed" type="checkbox" :value="point.id" :aria-label="`Включить «${point.name}» в группу`" />
          </label>
          <RouterLink :to="{ name: 'points', query: { id: point.id } }">{{ point.name }}</RouterLink>
        </li>
      </ul>
      <p v-if="!visible_points.length" class="hint">Пункты не найдены.</p>
    </fieldset>
  </EditorPanel>
</template>

<style scoped>
.membership { min-width: 0; margin: 0; padding: 8px; border: 1px solid var(--border); }
.member-list { max-height: 250px; margin: 8px 0 0; padding: 0; overflow-y: auto; list-style: none; }
.member-list li { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid var(--border); }
.member-check { display: grid; flex: none; place-items: center; width: 44px; height: 44px; }
.member-check input { width: 18px; height: 18px; }
.member-list a { flex: 1; min-width: 0; min-height: 44px; align-content: center; overflow-wrap: anywhere; }
</style>
