import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const api = { '/api': 'http://localhost:8787' }

export default defineConfig({
  // The folder in the S3 bucket. Use BASE_PATH=/next/ for a preview release.
  base: process.env.BASE_PATH ?? '/app/',
  plugins: [react(), tailwindcss()],
  server: { proxy: api },
  preview: { proxy: api },
  test: { environment: 'jsdom', setupFiles: './test/setup.ts' },
})
