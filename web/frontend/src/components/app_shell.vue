<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { NAV_GROUPS, get_items_in_group } from '@/navigation'
import { PHONE_QUERY, use_media_query } from '@/composables/use_media_query'
import { restore_station_session, station_connected, station_name } from '@/api/station_session'
import { clear_station_output } from '@/api/station_output'
import brand_mark from '../assets/app_icon_mark_dark.png'

const is_phone = use_media_query(PHONE_QUERY)
const menu = ref<HTMLDetailsElement | null>(null)
const router = useRouter()
const is_navigating = ref(false)

function close_menu(restore_focus = false): void {
  if (!is_phone.value || !menu.value?.open) return
  menu.value.open = false
  if (restore_focus) menu.value.querySelector('summary')?.focus()
}
router.beforeEach(() => { is_navigating.value = true })
router.afterEach(() => { is_navigating.value = false; close_menu(); clear_station_output() })
router.onError(() => { is_navigating.value = false })
onMounted(() => { void restore_station_session() })
</script>

<template>
  <div class="shell">
    <div v-if="is_navigating" class="route-progress" role="progressbar" aria-label="Загрузка"></div>
    <div class="sidebar">
      <header class="workspace-header">
        <div class="brand">
          <img class="brand-mark" :src="brand_mark" alt="" width="40" height="40" />
          <span class="brand-text"><strong>GEOSYNC</strong></span>
        </div>
      </header>
      <details ref="menu" class="nav-menu" :open="!is_phone" @keydown.esc.stop="close_menu(true)">
        <summary class="nav-trigger">
          <span class="mobile-object">{{ station_name || 'GEOSYNC' }}</span>
          <strong>{{ $route.meta.label }}</strong>
        </summary>
        <nav class="nav-list" aria-label="Разделы">
          <div v-for="group in NAV_GROUPS" :key="group" class="nav-group">
            <span class="nav-group-label">{{ group === 'SETUP' ? 'КОНФИГУРАЦИЯ' : 'ПОЛЕВАЯ РАБОТА' }}</span>
            <template v-for="item in get_items_in_group(group)" :key="item.name">
              <RouterLink v-if="item.name === 'field_node' || station_connected"
                :to="item.path" class="nav-item" active-class="nav-item-active"
                @click="close_menu(true)">{{ item.label }}</RouterLink>
              <span v-else class="nav-item nav-item-disabled" aria-disabled="true">{{ item.label }}</span>
            </template>
          </div>
        </nav>
      </details>
    </div>
    <header class="object-bar" @pointerdown="close_menu()">
      <div class="object-context">
        <span>Станция</span>
        <strong>{{ station_name || 'Не подключена' }}</strong>
      </div>
      <span :class="station_connected ? 'status-online' : 'status-offline'">{{ station_connected ? 'Подключено' : 'Нет соединения' }}</span>
    </header>
    <main class="content" @pointerdown="close_menu()">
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
  background: linear-gradient(180deg, #142338 0%, #101b2b 100%);
  border-right: 1px solid #26364b;
  color: var(--nav-text);
}

.workspace-header {
  min-width: 0;
  padding: 17px 18px;
  background: transparent;
  color: var(--nav-text);
  border-bottom: 1px solid #26364b;
}

.brand {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
}

.brand-mark {
  flex: none;
  width: 34px;
  height: 34px;
  object-fit: contain;
}

.brand-text { display: grid; min-width: 0; line-height: 1.15; }
.brand-text strong { font-size: 15px; letter-spacing: 0.055em; }
.brand-text small { overflow: hidden; color: var(--nav-muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }

.nav-trigger { display: none; }
.nav-list { padding: 18px 12px; }
.nav-group + .nav-group { margin-top: 20px; padding-top: 16px; border-top: 1px solid #29394d; }
.nav-group-label { display: block; padding: 4px 12px 9px; color: #8195ad; font-size: 10px; font-weight: 750; letter-spacing: .12em; }

.nav-item {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  text-align: left;
  overflow-wrap: anywhere;
  min-width: 0;
  min-height: 42px;
  padding: 10px 13px;
  margin: 3px 0;
  border-radius: 9px;
  font-weight: 550;
  color: var(--nav-text);
  text-decoration: none;
}

.nav-item:hover, .nav-item-active { background: #20364f; }
.nav-item-disabled { opacity: .42; cursor: not-allowed; }
.nav-item-active { box-shadow: inset 3px 0 #48c5b5; color: #ffffff; font-weight: 700; }

.object-bar {
  grid-area: objectbar;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
  min-height: 47px;
  padding: 8px clamp(16px, 2vw, 28px);
  background: #ffffff;
  border-bottom: 1px solid #e5ebf1;
  box-shadow: 0 2px 8px rgb(23 42 64 / .035);
}

.object-context { min-width: 0; overflow-wrap: anywhere; }
.status-online { color: var(--success-text); font-size: 12px; font-weight: 700; }
.status-offline { color: var(--text-secondary); font-size: 12px; }
.object-context span { margin-right: 10px; color: var(--text-secondary); font-size: 12px; }


.content {
  grid-area: content;
  min-width: 0;
  min-height: 0;
  padding: 24px clamp(18px, 2.5vw, 36px) 32px;
  background: var(--app-bg);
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
    background: #142338;
    border-bottom: 1px solid #26364b;
    color: #e5edf6;
  }

  .nav-trigger {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 8px 14px;
    color: #e5edf6;
    cursor: pointer;
    list-style: none;
  }
  .nav-trigger::-webkit-details-marker { display: none; }
  .nav-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .nav-trigger span { color: #9fb0c4; }
  .nav-list {
    position: absolute;
    top: 100%;
    inset-inline: 0;
    max-height: calc(100dvh - 48px - env(safe-area-inset-top));
    overflow-y: auto;
    overscroll-behavior: contain;
    background: #142338;
    box-shadow: 0 12px 28px rgb(10 20 34 / .24);
  }

  .nav-menu:not([open]) .nav-list { display: none; }
  .nav-item { min-height: 48px; }
}
</style>
