import { classifyNetworkError, nativeErrorDetail, networkFailureMessage } from './networkError'
import { i18n } from '../i18n'
import en from '../i18n/locales/en.json'
import es from '../i18n/locales/es.json'

// Builds the shape axios actually produces on React Native: message is always the literal
// 'Network Error' (RN dispatches a bare Event with no .message), and the real reason is
// only on the XHR's `_response`. See networkError.ts for the source references.
const rnError = (nativeMessage: string) => ({
  message: 'Network Error',
  code: 'ERR_NETWORK',
  request: { _response: nativeMessage, responseType: '' },
})

describe('classifyNetworkError', () => {
  // Exact strings observed from OkHttp / NSURLError. Host names are interpolated by the
  // platform, so the matchers must tolerate any host.
  const cases: Array<[string, string, string]> = [
    [
      'android cleartext',
      'CLEARTEXT communication to 10.0.2.2 not permitted by network security policy',
      'cleartext-blocked',
    ],
    [
      'ios ATS',
      'The resource could not be loaded because the App Transport Security policy requires the use of a secure connection.',
      'cleartext-blocked',
    ],
    [
      'android untrusted CA',
      'java.security.cert.CertPathValidatorException: Trust anchor for certification path not found.',
      'certificate-untrusted',
    ],
    [
      'ios invalid certificate',
      'The certificate for this server is invalid. You might be connecting to a server that is pretending to be “10.0.2.2” which could put your confidential information at risk.',
      'certificate-untrusted',
    ],
    ['ios generic TLS', 'An SSL error has occurred and a secure connection to the server cannot be made.', 'certificate-untrusted'],
    [
      'android hostname mismatch',
      'Hostname 10.0.2.2 not verified:\n    certificate: sha256/abc=\n    DN: CN=lyftr.lan\n    subjectAltNames: [lyftr.lan]',
      'hostname-mismatch',
    ],
    ['android connection refused', 'Failed to connect to /10.0.2.2:3000', 'unreachable'],
    ['ios connection refused', 'Could not connect to the server.', 'unreachable'],
  ]

  it.each(cases)('classifies %s', (_name, native, expected) => {
    expect(classifyNetworkError(rnError(native))).toBe(expected)
  })

  // A hostname mismatch is also an SSL failure, so ordering must not let the generic
  // certificate patterns swallow it.
  it('prefers hostname-mismatch over the generic certificate verdicts', () => {
    const native = 'Hostname 10.0.2.2 not verified: SSLHandshakeException'
    expect(classifyNetworkError(rnError(native))).toBe('hostname-mismatch')
  })

  it('reports a timeout from the axios code', () => {
    expect(classifyNetworkError({ code: 'ECONNABORTED', message: 'timeout of 8000ms exceeded' })).toBe('timeout')
  })

  // The shape Android actually produced when a refresh POST was black-holed: no axios
  // code, no _timedOut, just the native word on the XHR.
  it('reports a timeout that only the native detail names', () => {
    expect(classifyNetworkError({ request: { _response: 'timeout' } })).toBe('timeout')
  })

  it('reports a timeout flagged on the XHR', () => {
    expect(classifyNetworkError({ code: 'ERR_NETWORK', request: { _timedOut: true } })).toBe('timeout')
  })

  it('treats an HTTP response as not-a-transport-failure', () => {
    expect(classifyNetworkError({ response: { status: 500, data: {} } })).toBe('unknown')
  })

  it('falls back to unknown with no request (web axios)', () => {
    expect(classifyNetworkError({ message: 'Network Error', code: 'ERR_NETWORK' })).toBe('unknown')
  })

  it('falls back to unknown on an unrecognised native string', () => {
    expect(classifyNetworkError(rnError('something nobody has seen before'))).toBe('unknown')
  })
})

describe('nativeErrorDetail', () => {
  it('reads _response', () => {
    expect(nativeErrorDetail(rnError('boom'))).toBe('boom')
  })

  // The `response` getter returns '' once _hasError is set, so reading it instead of
  // `_response` would silently lose every native reason.
  it('ignores the wiped `response` getter and prefers _response', () => {
    const err = { request: { _response: 'real reason', response: '', responseType: '' } }
    expect(nativeErrorDetail(err)).toBe('real reason')
  })

  it('returns empty when responseText throws for a non-text responseType', () => {
    const err = {
      request: {
        get responseText(): string {
          throw new Error("responseText is only available if responseType is '' or 'text'")
        },
      },
    }
    expect(nativeErrorDetail(err)).toBe('')
  })

  it('returns empty with no request', () => {
    expect(nativeErrorDetail({ message: 'Network Error' })).toBe('')
  })
})

describe('networkFailureMessage', () => {
  it('never blames CORS on a native transport failure', () => {
    const msg = networkFailureMessage(
      rnError('CLEARTEXT communication to 10.0.2.2 not permitted by network security policy'),
    )
    expect(msg).not.toMatch(/CORS/)
    expect(msg).toMatch(/http:\/\//)
  })

  it('tells a private-CA user how to install their certificate', () => {
    const msg = networkFailureMessage(rnError('Trust anchor for certification path not found.'), 'full')
    expect(msg).toMatch(/certificate/i)
    expect(msg).toMatch(/Encryption & credentials/)
  })

  it('tells an iPhone user the iPhone way', () => {
    for (const native of ['The certificate for this server is invalid.', 'An SSL error has occurred and a secure connection to the server cannot be made.']) {
      const msg = networkFailureMessage(rnError(native), 'full')
      expect(msg).toMatch(/Certificate Trust Settings/)
      expect(msg).not.toMatch(/Encryption & credentials/)
    }
  })

  it('appends the raw native reason when it matches nothing, rather than guessing', () => {
    const msg = networkFailureMessage(rnError('brand new platform error'), 'full')
    expect(msg).toContain('brand new platform error')
  })

  // A browser names no reason for a refused origin: somebody running their own server has only this to go on.
  it('names CORS in a browser', () => {
    const g = globalThis as { document?: unknown }
    g.document = {}
    try {
      expect(networkFailureMessage({ message: 'Network Error', request: {} }, 'full')).toBe(en.errors.network.full.unknownWeb)
      expect(en.errors.network.full.unknownWeb).toMatch(/CORS/)
    } finally {
      delete g.document
    }
  })

  it('says where to look when the platform gives no reason', () => {
    expect(networkFailureMessage({ message: 'Network Error', request: {} }, 'full')).toBe(en.errors.network.full.unknown)
  })
})

// Somebody signing up reads these: the words of whoever runs a server are not theirs.
describe('what a person is told', () => {
  const values = (node: unknown): string[] => (typeof node === 'string' ? [node] : Object.values(node as object).flatMap(values))

  it('has no CORS and no backend in any language, but for the browser that cannot reach a server', () => {
    const web = [en.errors.network.full.unknownWeb, es.errors.network.full.unknownWeb]
    expect(values([en, es]).filter((s) => /\bCORS\b|back-?end/i.test(s) && !web.includes(s))).toEqual([])
  })
})

// The same failure, read in two moments. Configuring a server, you want the fix and will
// read four lines to get it. Mid-set with a Finish sheet open, you want to know whether to
// tap again — and the certificate explanation is 313 characters, which is eight lines
// inside that sheet, about something you cannot change until you are off the gym floor.
describe('brief vs full', () => {
  const cert = { request: { _response: 'Trust anchor for certification path not found' } }
  const timedOut = { code: 'ECONNABORTED' }

  it('defaults to brief, because most call sites are in-flow', () => {
    expect(networkFailureMessage(cert)).toBe(networkFailureMessage(cert, 'brief'))
  })

  it('keeps every brief message short enough to sit in a sheet', () => {
    for (const err of [cert, timedOut, { request: { _response: 'CLEARTEXT communication to 10.0.0.2 not permitted' } },
                       { request: { _response: 'Hostname lyftr.lan not verified' } },
                       { request: { _response: 'Failed to connect to /10.0.0.2:3000' } },
                       { message: 'something we have never seen' }]) {
      const msg = networkFailureMessage(err, 'brief')
      expect(msg.length).toBeLessThanOrEqual(90)
    }
  })

  it('still points somewhere when the fix is not "try again"', () => {
    expect(networkFailureMessage(cert, 'brief')).toMatch(/Server settings/)
  })

  it('keeps the long explanation for the screen where it can be acted on', () => {
    const full = networkFailureMessage(cert, 'full')
    expect(full.length).toBeGreaterThan(200)
    expect(full).toMatch(/reverse proxy/)
  })

  // In full it is the one thing that saves a self-hoster whose failure we did not classify.
  // In a sheet it is a raw native string in the middle of a sentence.
  it('carries the raw native reason only in full', () => {
    const odd = { request: { _response: 'ENETUNREACH somewhere deep in okhttp' } }
    expect(networkFailureMessage(odd, 'full')).toMatch(/ENETUNREACH/)
    expect(networkFailureMessage(odd, 'brief')).not.toMatch(/ENETUNREACH/)
  })
})

// The wording is looked up when the message is built, not when the module loads: a reader
// who switches language between two failures gets each in the language they had chosen.
describe('networkFailureMessage in es', () => {
  afterEach(async () => { await i18n.changeLanguage('en') })

  it('reads the es catalog after a language switch, and en again after restoring', async () => {
    const timeout = { code: 'ECONNABORTED' }
    expect(networkFailureMessage(timeout)).toBe(en.errors.network.brief.timeout)
    await i18n.changeLanguage('es')
    expect(networkFailureMessage(timeout)).toBe(es.errors.network.brief.timeout)
    expect(networkFailureMessage(timeout, 'full')).toBe(es.errors.network.full.timeout)
    await i18n.changeLanguage('en')
    expect(networkFailureMessage(timeout)).toBe(en.errors.network.brief.timeout)
  })

  it('keeps the raw native reason after the translated sentence', async () => {
    await i18n.changeLanguage('es')
    const odd = { request: { _response: 'ENETUNREACH somewhere deep in okhttp' } }
    expect(networkFailureMessage(odd, 'full')).toBe(
      es.errors.network.full.withDetail
        .replace('{{message}}', es.errors.network.full.unknown)
        .replace('{{detail}}', 'ENETUNREACH somewhere deep in okhttp'),
    )
  })
})
