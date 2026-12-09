import { describe, expect, it } from 'vitest'
import { resolveCacheRoot } from './cache-root'

describe('the folder for throwaway files', () => {
  const home = 'C:\\Users\\me'

  it('is the local app-data folder on Windows, not the roaming one', () => {
    expect(
      resolveCacheRoot({
        platform: 'win32',
        env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
        electronCache: 'C:\\Users\\me\\AppData\\Roaming',
        appData: 'C:\\Users\\me\\AppData\\Roaming',
        home
      })
    ).toBe('C:\\Users\\me\\AppData\\Local')
  })

  it('finds Local beside Roaming when the environment has no answer', () => {
    expect(
      resolveCacheRoot({ platform: 'win32', env: {}, electronCache: 'C:\\Users\\me\\AppData\\Roaming', appData: 'C:\\Users\\me\\AppData\\Roaming', home })
    ).toBe('C:\\Users\\me\\AppData\\Local')
  })

  it('still answers on Windows when Electron is no help', () => {
    expect(resolveCacheRoot({ platform: 'win32', env: {}, home })).toBe('C:\\Users\\me\\AppData\\Local')
  })

  it("leaves Electron's answer alone elsewhere", () => {
    expect(resolveCacheRoot({ platform: 'linux', env: { LOCALAPPDATA: 'ignored' }, electronCache: '/home/u/.cache', home: '/home/u' })).toBe('/home/u/.cache')
    expect(resolveCacheRoot({ platform: 'darwin', env: {}, electronCache: '/Users/u/Library/Caches', home: '/Users/u' })).toBe('/Users/u/Library/Caches')
  })

  it('falls back to the XDG rule when Electron has nothing', () => {
    expect(resolveCacheRoot({ platform: 'linux', env: { XDG_CACHE_HOME: '/x' }, home: '/home/u' })).toBe('/x')
    expect(resolveCacheRoot({ platform: 'linux', env: {}, home: '/home/u' })).toBe('/home/u/.cache')
  })
})
