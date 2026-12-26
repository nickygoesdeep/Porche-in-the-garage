import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const repoRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: 'web',
  envDir: repoRoot,
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  test: { root: repoRoot, include: ['tests/**/*.test.ts'] },
})
