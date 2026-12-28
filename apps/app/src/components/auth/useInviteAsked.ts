import { useEffect, useState } from 'react'
import { inviteRequired, type ServerInfo } from '@lyftr/shared'
import { askHostedInfo } from '../../lib/hostedAccount'

/** The hosted service asked again; no answer leaves what is held. */
export const askHostedAgain = () => askHostedInfo().catch(() => {})

/** Whether a form draws the invite code field. /info can be missing or older than the server's
 *  settings: refused for an invite the form never asked for, the field is shown at once, without
 *  waiting on the question that follows, which may fail. `forget` is for another server. */
export function useInviteAsked(info: ServerInfo | null | undefined, code: string | null | undefined, refresh: () => unknown) {
  const [refused, setRefused] = useState(false)
  const unasked = code === 'INVITE_CODE_INVALID' && !inviteRequired(info)
  useEffect(() => {
    if (!unasked) return
    setRefused(true)
    void refresh()
    // Once for each refusal: `refresh` is made anew at every draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])
  return { asked: inviteRequired(info) || refused || unasked, forget: () => setRefused(false) }
}
