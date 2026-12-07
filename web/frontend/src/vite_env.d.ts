/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the backend API. Empty means same origin, as in development. */
  readonly VITE_API_BASE_URL?: string
  /** Development only: backend the dev server proxies to. */
  readonly VITE_DEV_API_TARGET?: string
  /** Development only: Field_Node station the dev server proxies to. */
  readonly VITE_DEV_STATION_TARGET?: string
  /** Development only: operation token to use when the backend verifies them. */
  readonly VITE_DEV_OPERATION_TOKEN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
