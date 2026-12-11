<script setup lang="ts">
import { computed } from 'vue'
import {
  normalize_system_info,
  format_system_bytes,
  format_system_uptime,
  format_system_percent,
  format_system_load,
  format_system_timestamp,
} from '@/domain/system_info'

type RecordValue = Record<string, unknown>
const props = defineProps<{ value: unknown; title?: string }>()
const info = computed(() => normalize_system_info(props.value))
function record(value: unknown): RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as RecordValue : {}
}
const os = computed(() => record(info.value?.os))
const runtime = computed(() => record(info.value?.runtime))
const memory = computed(() => record(info.value?.memory))
const filesystem = computed(() => record(info.value?.filesystem))
function display(value: unknown): string {
  return value === null || value === undefined || value === '' ? '—' : String(value)
}
</script>

<template>
  <section v-if="info" class="system-info-panel" aria-label="Системная информация">
    <header class="system-info-heading">
      <div>
        <h3>{{ title || 'Параметры узла' }}</h3>
        <p>Состояние операционной системы и использование ресурсов узла</p>
      </div>
      <time>{{ format_system_timestamp(info.collected_at) }}</time>
    </header>

    <div class="system-info-grid">
      <section class="system-info-group">
        <h4><span class="system-info-symbol">◫</span> Операционная система</h4>
        <dl>
          <div><dt>Система</dt><dd>{{ display(os.name ?? os.system) }}</dd></div>
          <div><dt>Версия ядра</dt><dd>{{ display(os.kernel_release) }}</dd></div>
          <div><dt>Архитектура</dt><dd>{{ display(os.architecture) }}</dd></div>
          <div><dt>Имя узла</dt><dd>{{ display(os.hostname) }}</dd></div>
        </dl>
      </section>

      <section class="system-info-group">
        <h4><span class="system-info-symbol">◷</span> Процесс и нагрузка</h4>
        <dl>
          <div><dt>Версия Python</dt><dd>{{ display(runtime.python_version) }}</dd></div>
          <div><dt>PID процесса</dt><dd>{{ display(runtime.pid) }}</dd></div>
          <div><dt>Время работы</dt><dd>{{ format_system_uptime(runtime.uptime_seconds) }}</dd></div>
          <div><dt>Количество CPU</dt><dd>{{ display(runtime.cpu_count) }}</dd></div>
          <div><dt>Нагрузка 1 / 5 / 15 мин</dt><dd>{{ format_system_load(runtime.load_average_1_5_15) }}</dd></div>
        </dl>
      </section>

      <section class="system-info-group">
        <h4><span class="system-info-symbol">▤</span> Оперативная память</h4>
        <dl>
          <div><dt>Всего</dt><dd>{{ format_system_bytes(memory.total_bytes) }}</dd></div>
          <div><dt>Используется</dt><dd>{{ format_system_bytes(memory.used_bytes) }} <small>{{ format_system_percent(memory.used_bytes, memory.total_bytes) }}</small></dd></div>
          <div><dt>Доступно</dt><dd>{{ format_system_bytes(memory.available_bytes) }} <small>{{ format_system_percent(memory.available_bytes, memory.total_bytes) }}</small></dd></div>
        </dl>
      </section>

      <section class="system-info-group">
        <h4><span class="system-info-symbol">▱</span> Файловая система</h4>
        <dl>
          <div><dt>Каталог данных</dt><dd>{{ display(filesystem.path) }}</dd></div>
          <div><dt>Общий объём</dt><dd>{{ format_system_bytes(filesystem.total_bytes) }}</dd></div>
          <div><dt>Занято</dt><dd>{{ format_system_bytes(filesystem.used_bytes) }} <small>{{ format_system_percent(filesystem.used_bytes, filesystem.total_bytes) }}</small></dd></div>
          <div><dt>Свободно</dt><dd>{{ format_system_bytes(filesystem.free_bytes) }} <small>{{ format_system_percent(filesystem.free_bytes, filesystem.total_bytes) }}</small></dd></div>
        </dl>
      </section>
    </div>
  </section>
  <section v-else class="system-info-unavailable" role="status">
    Системная информация отсутствует или имеет неподдерживаемый формат.
  </section>
</template>

<style scoped>
.system-info-panel { display:grid; gap:14px; min-width:0; }
.system-info-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
.system-info-heading h3 { font-size:15px; }
.system-info-heading p,.system-info-heading time { margin:3px 0 0; color:var(--text-secondary); font-size:11px; }
.system-info-heading time { flex:none; text-align:right; }
.system-info-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
.system-info-group { min-width:0; padding:13px; border:1px solid var(--border); border-radius:10px; background:var(--surface); }
.system-info-group h4 { display:flex; align-items:center; gap:8px; margin:0 0 9px; color:var(--text-primary); font-size:13px; }
.system-info-symbol { display:inline-grid; place-items:center; width:25px; height:25px; border-radius:7px; background:var(--accent-soft-bg); color:var(--accent); font-size:15px; }
.system-info-group dl { display:grid; gap:0; margin:0; }
.system-info-group dl > div { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; padding:6px 0; border-top:1px solid var(--border); }
.system-info-group dt { color:var(--text-secondary); font-size:11px; }
.system-info-group dd { min-width:0; margin:0; text-align:right; overflow-wrap:anywhere; font-size:12px; font-weight:600; font-variant-numeric:tabular-nums; }
.system-info-group dd small { display:inline-block; margin-left:3px; color:var(--text-secondary); font-size:10px; font-weight:500; }
.system-info-unavailable { padding:12px; color:var(--text-secondary); }
@media(max-width:620px) { .system-info-grid { grid-template-columns:minmax(0,1fr); } .system-info-heading { flex-direction:column; } .system-info-heading time { text-align:left; } }
</style>
