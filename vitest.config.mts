import { defineConfig } from 'vitest/config'

/**
 * The unit tests: the window's pure logic, and the main process's media
 * boundary. Node by default - most of what is tested is data in, data out,
 * and needs no DOM at all. Layout is not tested here: a DOM without a layout
 * engine measures everything as 0x0, which is exactly how a popup that hangs
 * off the screen passes. That is scripts/ui-check.mjs's job.
 */
export default defineConfig({
  // A worker's file runs on import here, where there is no worker for it to run in. No test starts one.
  plugins: [
    {
      name: 'no-workers',
      enforce: 'pre',
      resolveId: (id) => (id.endsWith('?worker') ? '\0no-worker' : undefined),
      load: (id) => (id === '\0no-worker' ? 'export default class {}' : undefined)
    }
  ],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node'
  }
})
