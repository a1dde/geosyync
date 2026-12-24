import type { Component } from 'vue'
import { createRouter, createWebHashHistory, createWebHistory, type RouteRecordRaw } from 'vue-router'

import { NAVIGATION } from '@/navigation'
import { restore_station_session, station_connected } from '@/api/station_session'

const config_views: Record<string, () => Promise<{ default: Component }>> = {
  station_config: () => import('@/views/station_config_view.vue'),
  connection_config: () => import('@/views/station_config_view.vue'),
  wifi: () => import('@/views/station_config_view.vue'),
  connections: () => import('@/views/station_config_view.vue'),
  sensors: () => import('@/views/station_config_view.vue'),
  points: () => import('@/views/station_config_view.vue'),
  setups: () => import('@/views/station_config_view.vue'),
  schedule: () => import('@/views/station_config_view.vue'),
}

const views: Record<string, () => Promise<{ default: Component }>> = {
  field_node: () => import('@/views/station_home_view.vue'),
  readiness: () => import('@/views/station_readiness_view.vue'),
  ...config_views,
  operations: () => import('@/views/station_operations_view.vue'),
  output: () => import('@/views/station_output_view.vue'),
  data: () => import('@/views/station_data_view.vue'),
}

const config_props: Record<string, Record<string, unknown>> = {
  station_config: { section: 'station', title: 'Параметры станции' },
  connection_config: { section: 'connection', title: 'Связь со службой синхронизации' },
  wifi: { section: 'wifi', title: 'Wi-Fi станции' },
  connections: { section: 'devices', title: 'Тахеометры', device_kind: 'tps' },
  sensors: { section: 'devices', title: 'Датчики', device_kind: 'sensor' },
  points: { section: 'points', title: 'Пункты' },
  setups: { section: 'setups', title: 'Стояния' },
  schedule: { section: 'cycles', title: 'Циклы' },
}

function build_route(name: string, path: string, label: string, group: string): RouteRecordRaw {
  const component = views[name]
  if (!component) throw new Error(`Navigation item ${name} has no view`)
  return {
    path, name, component,
    meta: { label, group, requires_station: name !== 'field_node' },
    props: config_props[name],
  }
}

export const routes: RouteRecordRaw[] = [
  { path: '/', redirect: NAVIGATION[0]!.path },
  { path: '/station', redirect: NAVIGATION[0]!.path },
  { path: '/projects', redirect: NAVIGATION[0]!.path },
  { path: '/measure', redirect: '/operations' },
  { path: '/groups', redirect: '/points' },
  ...NAVIGATION.map((item) => build_route(item.name, item.path, item.label, item.group)),
]

export function create_app_router() {
  const router = createRouter({
    history: import.meta.env.MODE === 'android' ? createWebHashHistory() : createWebHistory(),
    routes,
  })
  router.beforeEach(async (to) => {
    if (to.meta.requires_station !== true) return true
    if (station_connected.value || await restore_station_session()) return true
    return { path: '/field-node', query: { next: to.fullPath } }
  })
  return router
}
