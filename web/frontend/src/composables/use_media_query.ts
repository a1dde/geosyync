import { onBeforeUnmount, ref, type Ref } from 'vue'

/** Matches the compact navigation breakpoint. */
export const PHONE_QUERY = '(max-width: 820px)'

/** Reactive `matchMedia`; false where the API is missing (tests, old browsers). */
export function use_media_query(query: string): Ref<boolean> {
  const is_matching = ref(false)
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return is_matching
  }
  const media_query_list = window.matchMedia(query)
  is_matching.value = media_query_list.matches
  const update = (event: MediaQueryListEvent) => {
    is_matching.value = event.matches
  }
  media_query_list.addEventListener?.('change', update)
  onBeforeUnmount(() => media_query_list.removeEventListener?.('change', update))
  return is_matching
}
