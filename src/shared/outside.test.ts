import { describe, expect, it } from 'vitest'
import { outsideUrl } from './outside'

describe('what is handed to the system to open', () => {
  it('takes web pages as they are', () => {
    expect(outsideUrl('https://example.org/a?b=c#d')).toBe('https://example.org/a?b=c#d')
    expect(outsideUrl('http://192.168.1.5:8080/')).toBe('http://192.168.1.5:8080/')
  })

  it.each(['file:///etc/passwd', 'slack://open', 'javascript:alert(1)', 'ms-msdt:/id', '//host/share', 'data:text/html,x', '', 'nonsense', null, 5, {}])('refuses %s', (raw) => {
    expect(outsideUrl(raw)).toBeNull()
  })

  it('keeps an ordinary mail link whole', () => {
    expect(outsideUrl('mailto:ada@example.org')).toBe('mailto:ada@example.org')
    expect(outsideUrl('mailto:ada@example.org?subject=Hello%20there&body=One%0D%0ATwo')).toBe('mailto:ada@example.org?subject=Hello%20there&body=One%0D%0ATwo')
    expect(outsideUrl('MAILTO:ada@example.org,bob+moho@example.org?Subject=1+1')).toBe('mailto:ada@example.org,bob%2Bmoho@example.org?subject=1%2B1')
  })

  // C8: some mail programs take a header of their own for a file to attach.
  it.each(['attach', 'attachment', 'Attach', 'cc', 'bcc', 'to', 'x-anything'])('drops %s from a mail link', (header) => {
    expect(outsideUrl(`mailto:ada@example.org?${header}=/home/ada/secret.txt&subject=Hi`)).toBe('mailto:ada@example.org?subject=Hi')
  })

  it('does not let an address or a subject bring a header back', () => {
    expect(outsideUrl('mailto:ada@example.org%3Fattach=/etc/passwd')).toBeNull()
    expect(outsideUrl('mailto:ada@example.org?subject=Hi%26attach=/etc/passwd')).toBe('mailto:ada@example.org?subject=Hi%26attach%3D%2Fetc%2Fpasswd')
    expect(outsideUrl('mailto:ada@example.org?subject=Hi%0D%0ABcc:x@example.org')).toBe('mailto:ada@example.org?subject=Hi%20Bcc%3Ax%40example.org')
    expect(outsideUrl('mailto:ada@example.org?subject=%E0%A4%A&attach=/x')).toBe('mailto:ada@example.org?subject=%25E0%25A4%25A')
  })
})
