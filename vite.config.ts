import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const api = `http://localhost:${env.API_PORT ?? 3001}`

  return {
    devtools: {
      apply: 'serve',
    },
    server: {
      proxy: {
        '/api': { target: api, changeOrigin: true },
        '/realtime': { target: api, changeOrigin: true, ws: true },
      },
    },
    plugins: [
      react(),
      babel({ presets: [reactCompilerPreset()] })
    ],
  }
})
