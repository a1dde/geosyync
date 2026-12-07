import type { Component } from 'vue'
import { createRouter, createWebHashHistory, createWebHistory, type RouteRecordRaw } from 'vue-router'

import { NAVIGATION } from '@/navigation'

/**
 * Routes are generated from the navigation contract, so a screen cannot appear
 * in the router without appearing in the navigation, and vice versa.
 */
const views: Record<string, () => Promise<{ default: Component }>> = {
  field_node: () => import('@/views/station_view.vue'),
  connections: () => import('@/views/tachymeters_view.vue'),
  sensors: () => import('@/views/sensors_view.vue'),
  points: () => import('@/views/points_view.vue'),
  groups: () => import('@/views/groups_view.vue'),
  schedule: () => import('@/views/schedule_view.vue'),
  measure: () => import('@/views/measure_view.vue'),
}

function _build_route(name: string, path: string, label: string, group: string): RouteRecordRaw {
  const view = views[name]
  if (!view) {
    throw new Error(`Navigation item ${name} has no view`)
  }
  return {
    path,
    name,
    component: view,
    meta: { label, group },
    props: name === 'sensors' ? { kind: 'sensor' } : ['connections', 'points', 'measure'].includes(name)
      ? (route) => {
          const value = route.query.id
          const record_id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : null
          return { record_id: record_id !== null && Number.isSafeInteger(record_id) && record_id > 0 ? record_id : null }
        }
      : undefined,
  }
}

export const routes: RouteRecordRaw[] = [
  { path: '/', redirect: NAVIGATION[0]!.path },
  { path: '/projects', redirect: NAVIGATION[0]!.path },
  { path: '/station', redirect: NAVIGATION[0]!.path },
  ...NAVIGATION.map((item) => _build_route(item.name, item.path, item.label, item.group)),
]

export function create_app_router() {
  return createRouter({ history: import.meta.env.MODE === 'android' ? createWebHashHistory() : createWebHistory(), routes })
}
