/**
 * Reading typed values out of a form draft, the same way on every screen.
 *
 * Drafts hold strings while the operator types, because an empty numeric input
 * has to mean "no value" rather than NaN or a silent zero. Each reader records a
 * problem instead of throwing, so one submit reports every bad field at once.
 */

import { ref, type Ref } from 'vue'

export function use_draft_fields(draft: Ref<Record<string, string>>) {
  const problems = ref<Record<string, string>>({})

  function raw(field: string): string {
    return (draft.value[field] ?? '').trim()
  }

  function clear(): void {
    problems.value = {}
  }

  function is_valid(): boolean {
    return Object.keys(problems.value).length === 0
  }

  function require_text(field: string, label: string): string {
    const value = raw(field)
    if (value === '') {
      problems.value[field] = `Заполните поле «${label}».`
    }
    return value
  }

  function optional_text(field: string): string | null {
    const value = raw(field)
    return value === '' ? null : value
  }

  function require_number(field: string, label: string): number {
    const value = raw(field)
    if (value === '') {
      problems.value[field] = `Заполните поле «${label}».`
      return 0
    }
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) {
      problems.value[field] = `В поле «${label}» введите число.`
      return 0
    }
    return parsed
  }

  function require_integer(field: string, label: string): number {
    const parsed = require_number(field, label)
    if (problems.value[field] === undefined && !Number.isInteger(parsed)) {
      problems.value[field] = `В поле «${label}» введите целое число.`
    }
    return parsed
  }

  /** Scale divides the entered value, e.g. 1000 to store millimetres as metres. */
  function optional_number(field: string, label: string, scale = 1): number | null {
    const value = raw(field)
    if (value === '') {
      return null
    }
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) {
      problems.value[field] = `В поле «${label}» введите число.`
      return null
    }
    return parsed / scale
  }

  function optional_integer(field: string, label: string): number | null {
    const parsed = optional_number(field, label)
    if (parsed !== null && !Number.isInteger(parsed)) {
      problems.value[field] = `В поле «${label}» введите целое число.`
    }
    return parsed
  }

  return {
    problems,
    clear,
    is_valid,
    require_text,
    optional_text,
    require_number,
    require_integer,
    optional_number,
    optional_integer,
  }
}
