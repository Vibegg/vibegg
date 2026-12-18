import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  resolve: {
    preserveSymlinks: true,
    dedupe: ['phaser'],
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
