/**
 * The monitoring object the operator is working with.
 *
 * This is a label, not a connection. The backend instance serves one database
 * fixed by its own configuration, so choosing another name here does not
 * redirect any request: that requires the administrative layer to route to the
 * instance serving that object.
 */

import { readonly, ref } from 'vue'

const STORAGE_KEY = 'geosync.active_project'

function _read_selected_project(): string {
  try {
    return sessionStorage.getItem(STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

const selected = ref(_read_selected_project())

export const active_project = readonly(selected)

export function select_project(name: string): void {
  selected.value = name
  try {
    if (name) {
      sessionStorage.setItem(STORAGE_KEY, name)
    } else {
      sessionStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Not fatal: the choice simply does not survive a reload.
  }
}

export function clear_project(): void {
  select_project('')
}
