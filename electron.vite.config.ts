import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
// @ts-expect-error - a plain .mjs script, shared with the daemon build scripts
import { versionLabel } from './scripts/version-label.mjs'

/**
 * The commit this build came from, stamped in at build time.
 *
 * "Which build am I running" is otherwise unanswerable from inside the app:
 * an AppImage keeps running from its own mount after the file on disk has
 * been replaced, so what is on screen and what is in the directory routinely
 * differ. A tree with uncommitted changes in it is not the commit it names,
 * and says so.
 *
 * Never fails the build: a source copy with no repository still has to
 * compile, and an unknown commit is a better answer than no build.
 */
function buildCommit(): string {
  try {
    const git = (...args: string[]): string =>
      execFileSync('git', args, { encoding: 'utf8' }).trim()
    const commit = git('rev-parse', '--short', 'HEAD')
    return git('status', '--porcelain') ? `${commit}-modified` : commit
  } catch {
    return 'unknown'
  }
}

const define = {
  __BUILD_COMMIT__: JSON.stringify(buildCommit()),
  __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
  // The release's version for a release build, "development" for anything
  // else - see scripts/version-label.mjs. Known at build time, so stamped in
  // rather than asked for over IPC.
  __APP_VERSION__: JSON.stringify(versionLabel())
}

// CommonJS files are strict only if they say so, and the bundler leaves it out unless asked.
const strict = true

export default defineConfig({
  main: {
    define,
    // entry.ts picks the client or the daemon's web helper; each is a chunk of
    // its own beside it, so `__dirname` is out/main for both, as it always was.
    build: { rolldownOptions: { input: { index: resolve('src/main/entry.ts') }, output: { chunkFileNames: '[name].js', strict } } }
  },
  preload: {
    build: {
      rolldownOptions: {
        input: {
          index: resolve('src/preload/index.ts'),
          webhelper: resolve('src/preload/webhelper.ts'),
          meetbridge: resolve('src/preload/meetbridge.ts')
        },
        output: { strict }
      }
    }
  },
  renderer: {
    define,
    root: resolve('src/renderer'),
    resolve: { alias: { '@': resolve('src/renderer/src') } },
    plugins: [react()],
    build: { rolldownOptions: { input: { index: resolve('src/renderer/index.html') } } }
  }
})
