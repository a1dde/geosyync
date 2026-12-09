import { fileURLToPath, URL } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'

/**
 * In development the browser talks to Field_Node through a same-origin Vite
 * proxy. The proxy keeps the complete /api/v1 path and strips only the
 * /station-api prefix. Production browser builds do not receive this shortcut;
 * the Android APK continues to use its native bridge.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend_target = env.VITE_DEV_API_TARGET || 'http://127.0.0.1:8000'
  const station_target = env.VITE_DEV_STATION_TARGET || 'http://127.0.0.1:8766'
  const backend_proxy = { target: backend_target, changeOrigin: true }
  return {
    plugins: [vue()],
    define: {
      'import.meta.env.VITE_DEV_STATION_TARGET': JSON.stringify(station_target),
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: '0.0.0.0',
      proxy: {
        // Main GEOSYNC application API (management screens).
        '/api': backend_proxy,
        '/health': backend_proxy,
        '/version': backend_proxy,
        // Separate Field_Node station API (field operator screen).
        '/station-api': {
          target: station_target,
          changeOrigin: true,
          rewrite: (path: string) => path.replace(/^\/station-api/, ''),
        },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['tests/**/test_*.ts'],
    },
  }
})
