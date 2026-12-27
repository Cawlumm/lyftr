import { serverDisclosureMode } from './serverDisclosure'

const base = { platform: 'ios', cloudOffered: false, ownServerUrl: '', needsOwnServerUrl: false, choice: 'self' as const, isHydrated: true }

describe('serverDisclosureMode', () => {
  it('web: closed, settings title, default host', () => {
    expect(serverDisclosureMode({ ...base, platform: 'web' })).toEqual({ initialOpen: false, required: false, label: 'settingsTitle' })
  })
  it('web: shows the saved host', () => {
    const m = serverDisclosureMode({ ...base, platform: 'web', ownServerUrl: 'https://gym.example.com' })
    expect(m).toMatchObject({ initialOpen: false, label: 'settingsTitle', host: 'gym.example.com', insecure: false })
  })
  it('native, no hosted address, nothing saved: open, not required', () => {
    expect(serverDisclosureMode(base)).toEqual({ initialOpen: true, required: false, label: 'settingsTitle' })
  })
  it('native, no hosted address, saved URL: closed with host', () => {
    expect(serverDisclosureMode({ ...base, ownServerUrl: 'https://gym.example.com' })).toMatchObject({
      initialOpen: false,
      required: false,
      label: 'settingsTitle',
      host: 'gym.example.com',
    })
  })
  it('native, hosted, cloud chosen: closed, self-hosting label', () => {
    expect(serverDisclosureMode({ ...base, cloudOffered: true, choice: 'cloud' })).toEqual({
      initialOpen: false,
      required: false,
      label: 'selfHosting',
    })
  })
  it('native, hosted, self chosen with nothing saved: open and required', () => {
    expect(serverDisclosureMode({ ...base, cloudOffered: true, needsOwnServerUrl: true })).toEqual({
      initialOpen: true,
      required: true,
      label: 'settingsTitle',
    })
  })
  it('native, hosted, own URL saved: closed, using + host', () => {
    expect(serverDisclosureMode({ ...base, cloudOffered: true, ownServerUrl: 'https://gym.example.com' })).toEqual({
      initialOpen: false,
      required: false,
      label: 'using',
      host: 'gym.example.com',
      insecure: false,
    })
  })
  it('flags an http own URL as insecure', () => {
    expect(serverDisclosureMode({ ...base, cloudOffered: true, ownServerUrl: 'http://192.168.1.5:3000' })).toMatchObject({
      label: 'using',
      host: '192.168.1.5:3000',
      insecure: true,
    })
  })
  it('does not auto-open before the store is hydrated', () => {
    expect(serverDisclosureMode({ ...base, isHydrated: false }).initialOpen).toBe(false)
    expect(serverDisclosureMode({ ...base, cloudOffered: true, needsOwnServerUrl: true, isHydrated: false })).toMatchObject({
      initialOpen: false,
      required: true,
    })
  })
})
