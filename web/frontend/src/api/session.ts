/**
 * The Root operation token of the current session.
 *
 * The backend issues no tokens and has no login: the administrative layer mints
 * a short-lived operation token and hands it to this client. It arrives either
 * in the launch URL or in session storage, and it is never derived from user
 * credentials typed here.
 */

const STORAGE_KEY = 'geosync.operation_token'

let token = ''

function _read_storage(): string {
  try {
    return sessionStorage.getItem(STORAGE_KEY) ?? ''
  } catch {
    // Storage can be unavailable in a locked-down browser; run without it.
    return ''
  }
}

function _write_storage(value: string): void {
  try {
    if (value) {
      sessionStorage.setItem(STORAGE_KEY, value)
    } else {
      sessionStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Not fatal: the token simply does not survive a reload.
  }
}

/** Take the token out of the launch URL so it does not linger in history. */
export function adopt_token_from_location(location: Location = window.location): void {
  const query = new URLSearchParams(location.search)
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''))
  const from_query = query.get('token') || query.get('auth_token')
  const from_hash = hash.get('token') || hash.get('auth_token')
  const supplied = from_query ?? from_hash
  if (!supplied) {
    return
  }
  set_operation_token(supplied)
  const cleaned = new URL(location.href)
  cleaned.searchParams.delete('token')
  cleaned.searchParams.delete('auth_token')
  cleaned.hash = ''
  window.history.replaceState({}, '', cleaned.toString())
}

export function set_operation_token(value: string): void {
  token = value.trim()
  _write_storage(token)
}

export function get_operation_token(): string {
  if (!token) {
    token = _read_storage()
  }
  return token
}

export function clear_operation_token(): void {
  token = ''
  _write_storage('')
}

export function has_operation_token(): boolean {
  return get_operation_token().length > 0
}

export type AccessMode = 'token' | 'dev-open' | 'blocked'

/**
 * The decision itself, without touching the environment. Exported so the
 * production answer can be pinned by a test; unused by the application, so the
 * bundler drops it from a build.
 */
export function resolve_access_mode(
  has_token: boolean,
  is_development_build: boolean,
): AccessMode {
  if (has_token) {
    return 'token'
  }
  return is_development_build ? 'dev-open' : 'blocked'
}

/**
 * How this session is allowed to talk to the backend.
 *
 * `dev-open` exists only for `npm run dev`: the developer is let into the
 * interface without a token, and the backend must be started with
 * `AUTH_REQUIRED=false` for the requests to succeed.
 *
 * The check is written against `import.meta.env.DEV` directly, which Vite
 * replaces with a literal at build time. A production build therefore contains
 * no development branch at all, rather than one that is merely unreachable.
 */
export function get_access_mode(): AccessMode {
  if (has_operation_token()) {
    return 'token'
  }
  if (import.meta.env.DEV) {
    return 'dev-open'
  }
  return 'blocked'
}

/**
 * Pick up the token a developer put in `.env` so `npm run dev` can run against
 * a backend that does verify tokens.
 *
 * The early return keeps the whole body out of a production bundle, so a token
 * left in `.env` can never be baked into a shipped build.
 */
export function adopt_dev_token(): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (has_operation_token()) {
    return
  }
  const supplied = import.meta.env.VITE_DEV_OPERATION_TOKEN
  if (typeof supplied === 'string' && supplied.trim()) {
    set_operation_token(supplied)
  }
}
