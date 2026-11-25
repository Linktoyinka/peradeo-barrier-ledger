/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// Local development only: `vite dev` and `vite preview` cannot run the /api function. Set
// SCAN_API_PROXY=https://peradeo-barrier-ledger-concept.vercel.app to forward /api there, so the
// browser still calls its own origin and no CORS header is needed. Unused on Vercel.
const scanApiProxy = process.env.SCAN_API_PROXY
const proxy = scanApiProxy ? { '/api': { target: scanApiProxy, changeOrigin: true, secure: true } } : undefined

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  build: { target: 'es2020' },
  server: { proxy },
  preview: { proxy },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'api/**/*.test.ts'] },
})
