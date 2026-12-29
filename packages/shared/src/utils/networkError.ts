import { i18n } from '../i18n'

// Classifies transport-level failures (no HTTP response) into something actionable.
//
// Why this exists: axios reports every response-less failure identically. RN's XHR
// dispatches a bare `new Event('error')` with no `.message`, and axios falls back to the
// literal string 'Network Error' with code ERR_NETWORK (axios/lib/adapters/xhr.js). So a
// blocked-cleartext request, an untrusted certificate, a refused connection and a DNS
// failure are indistinguishable from `err.message` alone — which is how a self-hosted
// user hit two different native blocks and got told to check CORS (issue #79).

export type NetworkFailure =
  | 'cleartext-blocked'
  | 'certificate-untrusted'
  | 'hostname-mismatch'
  | 'timeout'
  | 'unreachable'
  | 'unknown'

// React Native stashes the real native error on the XHR: RCTNetworking passes Android's
// Throwable.getMessage() / iOS's NSError.localizedDescription into __didCompleteResponse,
// which assigns it to `_response` and sets `_hasError`. Read `_response`/`responseText`
// and NEVER `response` — the `response` getter returns '' once `_hasError` is set
// (react-native/Libraries/Network/XMLHttpRequest.js). On web this is always empty.
export const nativeErrorDetail = (err: any): string => {
  const xhr = err?.request
  if (!xhr) return ''
  try {
    return String(xhr._response ?? xhr.responseText ?? '').trim()
  } catch {
    // responseText throws unless responseType is '' or 'text'.
    return ''
  }
}

// NSURLError's own sentences for a certificate it will not take; Android's name Java classes.
const IOS_CERTIFICATE = /certificate for this server is invalid|An SSL error has occurred/i

// Ordered most-specific first: a hostname mismatch and a missing trust anchor are both
// SSL failures, so the narrow patterns have to win before the generic SSL ones.
const PATTERNS: ReadonlyArray<[RegExp, NetworkFailure]> = [
  // React Native reports a timed-out request as the bare string 'timeout' on the XHR,
  // and does NOT reliably set _timedOut or axios's ECONNABORTED the way the web adapter
  // does - observed on Android against a black-holed refresh POST (#145), where this fell
  // through to the generic copy with '(timeout)' tacked on the end. The word that matters
  // to the user is that the server was too slow, not that the URL might be wrong.
  [/^timeout$/i, 'timeout'],
  [/CLEARTEXT communication to .* not permitted/i, 'cleartext-blocked'],
  [/App Transport Security policy requires the use of a secure connection/i, 'cleartext-blocked'],
  [/Hostname .* not verified/i, 'hostname-mismatch'],
  [/Trust anchor for certification path not found/i, 'certificate-untrusted'],
  [/CertPathValidatorException|SSLHandshakeException/i, 'certificate-untrusted'],
  [IOS_CERTIFICATE, 'certificate-untrusted'],
  [/Failed to connect to|Could not connect to the server|ECONNREFUSED/i, 'unreachable'],
]

export const classifyNetworkError = (err: any): NetworkFailure => {
  // A response means the request completed; this is an HTTP-level problem, not transport.
  if (err?.response) return 'unknown'
  if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT') return 'timeout'
  if (err?.request?._timedOut) return 'timeout'

  const detail = nativeErrorDetail(err)
  if (!detail) return 'unknown'

  for (const [pattern, verdict] of PATTERNS) {
    if (pattern.test(detail)) return verdict
  }
  return 'unknown'
}

// CORS is a browser concept: a native app sends no Origin header, so the server never evaluates it.
// In a browser a refused origin looks like a dead server, and whoever set the server up needs the hint.
const isWeb = (): boolean => typeof document !== 'undefined'

// The same failure has to be said two different ways, because it is read in two very
// different moments.
//
// 'full' is for someone who is configuring a server and wants the fix: the sign-in
// screen and the Server-settings probe. Those explanations are long on purpose - they
// carry hard-won detail about cleartext policy and CA trust that a self-hoster cannot
// get anywhere else.
//
// 'brief' is for someone who is USING the app and just tapped a button. Mid-set, the
// certificate explanation is 313 characters - eight lines inside a Finish Workout sheet,
// pushing the buttons toward the fold - to tell them something they cannot act on until
// they are off the gym floor anyway. It says what happened and where the fix lives, and
// stops. NN/g's error guidance and progressive disclosure both land here: the most
// important information first, the details where they are actionable.
export type MessageDetail = 'brief' | 'full'

// Each one names the cause and, where the fix is somewhere the user can go, points at it.
// A short message that offers no way forward is not brief, it is unhelpful.
// Catalog keys, not text: the sentence is looked up when it is shown, so it follows the
// language the reader has chosen by then rather than the one the module loaded in.
const BRIEF = {
  'cleartext-blocked': 'errors.network.brief.cleartextBlocked',
  'certificate-untrusted': 'errors.network.brief.certificateUntrusted',
  'hostname-mismatch': 'errors.network.brief.hostnameMismatch',
  timeout: 'errors.network.brief.timeout',
  unreachable: 'errors.network.brief.unreachable',
  // No raw native string here: in full it is diagnostic gold, in a sheet it is noise.
  unknown: 'errors.network.brief.unknown',
} as const satisfies Record<NetworkFailure, string>

export const networkFailureMessage = (err: any, detail: MessageDetail = 'brief'): string => {
  if (detail === 'brief') return i18n.t(BRIEF[classifyNetworkError(err)])
  switch (classifyNetworkError(err)) {
    // Deliberately does NOT say "update the app". This build already permits cleartext, so
    // if the OS still blocked it the cause is something an update can't fix — most likely
    // iOS, where NSAllowsLocalNetworking covers LAN IPs, `.local` and unqualified names but
    // NOT a custom TLD like `.lan`. Promising an update would send that user in circles.
    case 'cleartext-blocked':
      return i18n.t('errors.network.full.cleartextBlocked')
    // Leads with the real-certificate path on purpose. Installing a CA is a device-wide
    // action — it affects every app that trusts the user store, not just Lyftr — so it is
    // offered as the fallback it is, not as the headline fix.
    case 'certificate-untrusted':
      // The way to install your own CA differs by phone, and the native words say which this is.
      return i18n.t(IOS_CERTIFICATE.test(nativeErrorDetail(err))
        ? 'errors.network.full.certificateUntrustedIos'
        : 'errors.network.full.certificateUntrusted')
    case 'hostname-mismatch':
      return i18n.t('errors.network.full.hostnameMismatch')
    case 'timeout':
      return i18n.t('errors.network.full.timeout')
    case 'unreachable':
      return i18n.t('errors.network.full.unreachable')
    default: {
      const base = i18n.t(isWeb() ? 'errors.network.full.unknownWeb' : 'errors.network.full.unknown')
      // Surface the raw native reason rather than guessing: an unmatched string is exactly
      // the case where our copy would otherwise be confidently wrong.
      const detail = nativeErrorDetail(err)
      return detail ? i18n.t('errors.network.full.withDetail', { message: base, detail }) : base
    }
  }
}
