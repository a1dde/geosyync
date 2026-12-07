<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import { get_access_mode } from '@/api/session'
import { NAVIGATION } from '@/navigation'
import { PHONE_QUERY, use_media_query } from '@/composables/use_media_query'
import brand_mark from '../assets/app_icon_mark_dark.png'

const current_project = ref('')
const is_android_preview = import.meta.env.MODE === 'android'
const is_phone = use_media_query(PHONE_QUERY)
const menu = ref<HTMLDetailsElement | null>(null)

const access = computed(() => get_access_mode())
const route = useRoute()

function close_menu(restore_focus = false): void {
  if (!is_phone.value || !menu.value?.open) return
  menu.value.open = false
  if (restore_focus) menu.value.querySelector('summary')?.focus()
}

/** A lazily loaded screen shows a progress bar instead of a blank page. */
const is_navigating = ref(false)
const router = useRouter()
watch(
  () => route.name,
  async (route_name, _previous, on_cleanup) => {
    let is_current = true
    on_cleanup(() => {
      is_current = false
    })
    if (route_name == null || route_name === 'field_node') {
      current_project.value = ''
      return
    }
    try {
      const project_name = await api.current_project()
      if (is_current) current_project.value = project_name
    } catch {
      if (is_current) current_project.value = ''
    }
  },
  { immediate: true },
)
router.beforeEach(() => {
  is_navigating.value = true
})
router.afterEach(() => {
  is_navigating.value = false
  close_menu()
})
router.onError(() => {
  is_navigating.value = false
})
</script>

<template>
  <div class="shell">
    <div v-if="is_navigating" class="route-progress" role="progressbar" aria-label="Загрузка"></div>

    <div class="sidebar">
      <header class="workspace-header">
        <div class="brand">
          <img class="brand-mark" :src="brand_mark" alt="" width="40" height="40" />
          <span class="brand-text">
            <strong>GEOSYNC</strong>
          </span>
        </div>
      </header>

      <details ref="menu" class="nav-menu" :open="!is_phone" @keydown.esc.stop="close_menu(true)">
        <summary class="nav-trigger">
          <span class="mobile-object">{{ current_project || 'GEOSYNC' }}</span>
          <strong>{{ $route.meta.label }}</strong>
        </summary>
        <nav class="nav-list" aria-label="Разделы">
          <RouterLink
            v-for="item in NAVIGATION"
            :key="item.name"
            :to="item.path"
            class="nav-item"
            active-class="nav-item-active"
            @click="close_menu(true)"
          >{{ item.label }}</RouterLink>
        </nav>
      </details>
    </div>

    <header class="object-bar" @pointerdown="close_menu()">
      <div class="object-context">
        <span>Рабочий объект</span>
        <strong>{{ current_project || '—' }}</strong>
      </div>

    </header>

    <main class="content" @pointerdown="close_menu()">
      <p v-if="is_android_preview && $route.name !== 'field_node'" class="notice access-notice">Режим просмотра. Данные и операции центрального сервиса недоступны.</p>
      <p v-else-if="access === 'blocked' && $route.name !== 'field_node'" class="notice notice-error access-notice">
        Доступ не подтверждён. Откройте GEOSYNC заново из системы управления объектами.
      </p>
      <p v-else-if="access === 'dev-open' && $route.name !== 'field_node'" class="notice access-notice dev-notice">
        Тестовый сеанс без подтверждения доступа.
      </p>
      <RouterView />
    </main>

  </div>
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-areas: 'sidebar objectbar' 'sidebar content';
  height: 100%;
}

.route-progress {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 50;
  width: 100%;
  height: 3px;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  background-size: 50% 100%;
  background-repeat: no-repeat;
  animation: progress 1s linear infinite;
}

@keyframes progress {
  from {
    background-position: -50% 0;
  }

  to {
    background-position: 150% 0;
  }
}

.sidebar {
  grid-area: sidebar;
  min-height: 0;
  overflow-y: auto;
  background: var(--nav-bg);
  border-right: 1px solid var(--nav-edge);
  color: var(--nav-text);
}

.workspace-header {
  min-width: 0;
  padding: 8px 14px;
  background: var(--nav-bg);
  color: var(--nav-text);
  border-bottom: 1px solid var(--nav-edge);
}

.brand {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
}

.brand-mark {
  flex: none;
  width: 30px;
  height: 30px;
  object-fit: contain;
}

.brand-text { display: grid; min-width: 0; line-height: 1.15; }
.brand-text strong { font-size: 15px; letter-spacing: 0.055em; }
.brand-text small { overflow: hidden; color: var(--nav-muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }

.nav-trigger { display: none; }
.nav-list { padding: 10px 8px; }

.nav-item {
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  overflow-wrap: anywhere;
  min-width: 0;
  min-height: 36px;
  padding: 8px 10px;
  border-radius: var(--radius);
  color: var(--nav-text);
  text-decoration: none;
}

.nav-item:hover, .nav-item-active { background: var(--nav-selected); }
.nav-item-active { box-shadow: inset 3px 0 var(--nav-accent); color: var(--text-primary); font-weight: 600; }

.object-bar {
  grid-area: objectbar;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
  min-height: 47px;
  padding: 8px clamp(16px, 2vw, 28px);
  background: var(--nav-bg);
  border-bottom: 1px solid var(--nav-edge);
}

.object-context { min-width: 0; overflow-wrap: anywhere; }
.object-context span { margin-right: 10px; color: var(--text-secondary); font-size: 12px; }


.content {
  grid-area: content;
  min-width: 0;
  min-height: 0;
  padding: 16px clamp(16px, 2vw, 28px) 24px;
  overflow-x: hidden;
  overflow-y: auto;
}

.access-notice { margin-bottom: 16px; }
.dev-notice { background: var(--warning-bg); border-color: var(--warning-text); color: var(--warning-text); }

@media (min-width: 821px) and (max-width: 1180px) {
  .shell { grid-template-columns: var(--rail-width) minmax(0, 1fr); }
  .workspace-header { padding: 12px 4px; }
  .brand { justify-content: center; }
  .brand-text { display: none; }
  .nav-list { padding: 6px 4px; }
  .nav-item { font-size: 12px; padding-inline: 4px; }
  .content { padding: 18px; }
}

@media (max-width: 820px) {
  .shell {
    height: 100vh;
    height: 100dvh;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas: 'menu' 'content';
  }

  .sidebar { display: contents; }
  .object-bar, .workspace-header { display: none; }
  .mobile-object { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nav-trigger strong { flex: none; }
  .content { padding: 14px 12px calc(18px + env(safe-area-inset-bottom)); overscroll-behavior: contain; }

  .nav-menu {
    grid-area: menu;
    padding-top: env(safe-area-inset-top);
    position: relative;
    z-index: 20;
    min-width: 0;
    background: var(--nav-bg);
    border-bottom: 1px solid var(--nav-edge);
  }

  .nav-trigger {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 8px 14px;
    color: var(--text-primary);
    cursor: pointer;
    list-style: none;
  }
  .nav-trigger::-webkit-details-marker { display: none; }
  .nav-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .nav-trigger span { color: var(--text-secondary); }
  .nav-list {
    position: absolute;
    top: 100%;
    inset-inline: 0;
    max-height: calc(100dvh - 48px - env(safe-area-inset-top));
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--nav-bg);
    box-shadow: 0 6px 18px rgb(20 33 48 / 0.14);
  }

  .nav-menu:not([open]) .nav-list { display: none; }
  .nav-item { min-height: 48px; }
}
</style>
