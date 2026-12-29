import { describe, expect, it } from 'vitest'
import { serverSettingsLabel } from './serversettings'

const group = (service: string, kind: string, id = `${service}:me|guild:5`) => ({ id, service, kind }) as Parameters<typeof serverSettingsLabel>[0]

describe('serverSettingsLabel', () => {
  it('names the settings as the service does', () => {
    expect(serverSettingsLabel(group('discord', 'guild'))).toBe('Server settings')
    expect(serverSettingsLabel(group('stoat', 'guild', 'stoat:me|server:5'))).toBe('Server settings')
    expect(serverSettingsLabel(group('fluxer', 'guild'))).toBe('Community settings')
    expect(serverSettingsLabel(group('steam', 'guild', 'steam:me|steamgroup:7'))).toBe('Group settings')
  })
  it('has none for an account, a space, or a service without them', () => {
    expect(serverSettingsLabel(group('discord', 'account', 'account:discord:me'))).toBeNull()
    expect(serverSettingsLabel(group('matrix', 'space'))).toBeNull()
    expect(serverSettingsLabel(group('slack', 'guild'))).toBeNull()
  })
})
