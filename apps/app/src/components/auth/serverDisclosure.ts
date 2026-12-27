import { isInsecureServerUrl, type ServerChoice } from '@lyftr/shared'

export type DisclosureLabel = 'settingsTitle' | 'selfHosting' | 'using'

export interface DisclosureInput {
  platform: string
  cloudOffered: boolean
  ownServerUrl: string
  needsOwnServerUrl: boolean
  choice: ServerChoice
  isHydrated: boolean
}

export interface DisclosureMode {
  initialOpen: boolean
  required: boolean
  label: DisclosureLabel
  host?: string
  insecure?: boolean
}

const hostOf = (url: string) => url.replace(/^https?:\/\//, '')

// What the server disclosure shows for the store's state. The hosted address is never a host here.
export function serverDisclosureMode(i: DisclosureInput): DisclosureMode {
  const own = i.ownServerUrl
  const ownInfo = own ? { host: hostOf(own), insecure: isInsecureServerUrl(own) } : {}
  const closed = (label: DisclosureLabel, extra: Partial<DisclosureMode> = {}): DisclosureMode => ({
    initialOpen: false,
    required: false,
    label,
    ...extra,
  })

  if (i.platform === 'web' || !i.cloudOffered) {
    // Native with no hosted address and nothing saved has no default server: open until one is set.
    if (i.platform !== 'web' && !own) {
      return { initialOpen: i.isHydrated, required: false, label: 'settingsTitle' }
    }
    return closed('settingsTitle', ownInfo)
  }
  if (i.needsOwnServerUrl) return { initialOpen: i.isHydrated, required: true, label: 'settingsTitle' }
  if (i.choice === 'self' && own) return closed('using', ownInfo)
  return closed('selfHosting')
}
