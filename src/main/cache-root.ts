import path from 'node:path'

/**
 * Where this machine keeps throwaway files, given what the platform reports.
 *
 * Electron's `cache` path is not `%LOCALAPPDATA%` on Windows: it comes back as
 * the roaming `%APPDATA%`, which is copied around with a domain profile and is
 * the wrong place for a log that grows (#354). So on Windows the local app-data
 * folder wins - the environment first, then the `appData` folder's sibling
 * `Local`, then whatever Electron said.
 *
 * Elsewhere Electron's answer stands (`~/.cache`, `~/Library/Caches`); `cache`
 * is not among the names in `getPath`'s typings, hence `electronCache` being
 * passed in by the caller, which does the guarded lookup.
 */
export function resolveCacheRoot(opts: {
  platform: NodeJS.Platform
  env: Record<string, string | undefined>
  electronCache?: string
  appData?: string
  home: string
}): string {
  const { platform, env, electronCache, appData, home } = opts
  if (platform === 'win32') {
    if (env['LOCALAPPDATA']) return env['LOCALAPPDATA']
    if (appData) return path.win32.join(appData, '..', 'Local')
    if (electronCache) return electronCache
    return path.win32.join(home, 'AppData', 'Local')
  }
  if (electronCache) return electronCache
  return env['XDG_CACHE_HOME'] || path.join(home, '.cache')
}
