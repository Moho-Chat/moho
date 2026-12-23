import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: class {}, ipcMain: {}, session: {} }))
const { fromPage, meetAddress, meetCookies, meetMayVisit } = await import('./google-meet')

describe('the hidden Google Meet page', () => {
  it("is given Google's own cookies, where the browser keeps them, and none of the chat's", () => {
    const cookies = meetCookies({ SID: 'a', SAPISID: 'b', '__Secure-1PSIDTS': 'c', LSID: 'd', '__Host-1PLSID': 'e', COMPASS: 'f', OSID: 'g', '__Secure-OSID': 'h', HSID: '' })
    expect(cookies.map((c) => [c.name, c.domain ?? new URL(c.url).hostname, c.httpOnly])).toEqual([
      ['SID', '.google.com', true],
      ['SAPISID', '.google.com', false],
      ['__Secure-1PSIDTS', '.google.com', true],
      ['LSID', 'accounts.google.com', true],
      ['__Host-1PLSID', 'accounts.google.com', true]
    ])
    expect(cookies.every((c) => c.secure)).toBe(true)
  })

  it('opens a meeting and nothing else, in English', () => {
    expect(meetAddress('https://meet.google.com/abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij?hl=en')
    expect(meetAddress('https://meet.google.com/abc-defg-hij?authuser=1&hl=de#x')).toBe('https://meet.google.com/abc-defg-hij?authuser=1&hl=en')
    expect(meetAddress('https://meet.google.com/new')).toBe('https://meet.google.com/new?hl=en')
    expect(meetAddress('https://meet.google.com/lookup/team-standup')).toBe('https://meet.google.com/lookup/team-standup?hl=en')
    for (const url of ['http://meet.google.com/abc', 'https://meet.google.com.example.org/abc', 'https://example.org/abc', 'https://a@meet.google.com/abc', 'https://meet.google.com:444/abc', 'https://meet.google.com/a/b/c', 'javascript:1', '']) expect(meetAddress(url)).toBeNull()
  })

  it("goes to Meet and through Google's sign-in, and no further", () => {
    for (const url of ['https://meet.google.com/abc', 'https://accounts.google.com/v3/signin', 'https://accounts.google.co.uk/accounts/SetSID', 'https://accounts.google.de/x', 'https://workspace.google.com/products/meet/']) expect(meetMayVisit(url)).toBe(true)
    for (const url of ['https://example.org/', 'https://google.com.example.org/', 'https://meet.google.com@example.org/', 'http://meet.google.com/', 'https://mail.google.com/', 'file:///etc/passwd', 'nonsense']) expect(meetMayVisit(url)).toBe(false)
  })

  it('is read as a stranger: only messages that are known, and none too heavy', () => {
    expect(fromPage('{"type":"state","state":"connected"}')).toEqual({ type: 'state', state: 'connected' })
    for (const raw of ['{"type":"rpc"}', 'null', '3', '{', { type: 'state' }, undefined, `{"type":"state","detail":"${'x'.repeat(1 << 20)}"}`]) expect(fromPage(raw)).toBeNull()
  })
})
