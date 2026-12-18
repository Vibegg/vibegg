import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  resolve: {
    preserveSymlinks: true,
    dedupe: ['phaser'],
  },
  optimizeDeps: {
    exclude: ['@vibegg/core', '@vibegg/input', '@vibegg/platformer', '@vibegg/ui'],
  },
})
