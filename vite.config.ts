import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import vercel from './vercel.json' with { type: 'json' }
import { siteBuild } from './web/build/siteBuild.js'

const repoRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: 'web',
  envDir: repoRoot,
  plugins: [react(), siteBuild()],
  build: { outDir: '../dist', emptyOutDir: true },
  // The browser tests run on the preview, so they meet the same headers as people do.
  preview: { headers: Object.fromEntries(vercel.headers.flatMap((rule) => rule.headers).map(({ key, value }) => [key, value])) },
  test: { root: repoRoot, include: ['tests/**/*.test.ts'] },
})
