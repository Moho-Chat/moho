import { describe, expect, it } from 'vitest'
import { isRemoteFileUrl } from './remote-path'

// #345: a file:// URL with a host is an SMB request on Windows, and offers the person's NetNTLM hash.
describe('file URLs to another machine', () => {
  it.each(['file://evil/share/a.png', 'file://192.168.1.5/a/b.png', 'file:////evil/share/a.png', 'file:///\\\\evil\\share\\a.png', 'FILE://Evil/x'])(
    'refuses %s',
    (url) => {
      expect(isRemoteFileUrl(url)).toBe(true)
    }
  )

  it.each([
    'file:///C:/Users/John/AppData/Local/Programs/moho/resources/app.asar/out/renderer/index.html',
    'file:///home/me/x.png',
    'file://localhost/C:/x.png',
    'https://evil/share/a.png',
    'moho-media://file/?p=x',
    'not a url'
  ])('lets %s through', (url) => {
    expect(isRemoteFileUrl(url)).toBe(false)
  })
})
