import { fileURLToPath, URL } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'

/**
 * In development the dev server proxies the backend, so the browser talks to a
 * single origin. That keeps CORS out of the picture entirely instead of
 * loosening it on the backend for the sake of local work.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.VITE_DEV_API_TARGET || 'http://127.0.0.1:8000'
  const proxied = { target: backend, changeOrigin: true }
  const station_proxy = env.VITE_DEV_STATION_TARGET
    ? {
        target: env.VITE_DEV_STATION_TARGET,
        changeOrigin: true,
        rewrite: (path: string) => path.replace(/^\/station-api/, '/api/v1'),
      }
    : undefined

  return {
    plugins: [vue()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      proxy: {
        '/api': proxied,
        '/health': proxied,
        '/version': proxied,
        ...(station_proxy ? { '/station-api': station_proxy } : {}),
      },
    },
    test: {
      environment: 'jsdom',
      include: ['tests/**/test_*.ts'],
    },
  }
})
