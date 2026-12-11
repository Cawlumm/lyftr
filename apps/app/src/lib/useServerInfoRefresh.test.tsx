import { Text } from 'react-native'
import { act, render, screen } from '@testing-library/react-native'
import { refreshServerInfoFor, useServerInfoFor } from '@lyftr/shared'

const BASE = 'https://refresh.example'
const info = (extra: object = {}) => ({ ok: true as const, info: { name: 'lyftr', version: '1', ...extra } })

function Probe() {
  const i = useServerInfoFor(BASE, probe)
  return <Text>{i ? `v${i.version}${i.invite_required ? ' invite' : ''}` : 'none'}</Text>
}
const probe = jest.fn()

describe('refreshServerInfoFor', () => {
  it('replaces the cached /info for a mounted screen, and a failed re-probe keeps it', async () => {
    probe.mockResolvedValueOnce(info())
    await render(<Probe />)
    expect(await screen.findByText('v1')).toBeTruthy()

    probe.mockResolvedValueOnce(info({ invite_required: true }))
    await act(async () => { await refreshServerInfoFor(BASE, probe) })
    expect(screen.getByText('v1 invite')).toBeTruthy()

    // A failed re-probe changes nothing.
    probe.mockResolvedValueOnce({ ok: false })
    await act(async () => { await refreshServerInfoFor(BASE, probe) })
    expect(screen.getByText('v1 invite')).toBeTruthy()
  })
})
