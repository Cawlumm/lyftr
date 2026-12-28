import { createHash } from 'crypto'

process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = '1-abc.apps.googleusercontent.com'
process.env.EXPO_PUBLIC_APPLE_SIGN_IN = '1'

const mockApple = jest.fn()
const mockOpen = jest.fn()
let mockEnvironment = 'standalone'
jest.mock('expo-apple-authentication', () => ({ signInAsync: (ask: unknown) => mockApple(ask), AppleAuthenticationScope: { EMAIL: 1 } }))
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: (url: string, back: string) => mockOpen(url, back) }))
jest.mock('expo-constants', () => ({ __esModule: true, default: { get executionEnvironment() { return mockEnvironment } }, ExecutionEnvironment: { StoreClient: 'storeClient' } }))
jest.mock('expo-crypto', () => {
  const crypto = require('crypto')
  return {
    getRandomBytes: (n: number) => new Uint8Array(crypto.randomBytes(n)),
    digestStringAsync: async (_: string, text: string, { encoding }: { encoding: 'hex' | 'base64' }) => crypto.createHash('sha256').update(text).digest(encoding),
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { HEX: 'hex', BASE64: 'base64' },
  }
})

const load = () => {
  let it!: typeof import('./socialSignIn')
  jest.isolateModules(() => { it = require('./socialSignIn.ios') })
  return it
}
const hex = (text: string) => createHash('sha256').update(text).digest('hex')
const BACK = 'com.googleusercontent.apps.1-abc:/oauth2redirect'
const mockFetch = jest.fn()
const realFetch = global.fetch
beforeEach(() => { jest.clearAllMocks(); mockEnvironment = 'standalone'; global.fetch = mockFetch as never })
afterAll(() => { global.fetch = realFetch })

it('offers Apple first, and no Apple in Expo Go', () => {
  expect(load().askable).toEqual(['apple', 'google'])
  mockEnvironment = 'storeClient'
  expect(load().askable).toEqual(['google'])
})

it('Apple gets the hash of the nonce, our server the nonce', async () => {
  mockApple.mockResolvedValue({ identityToken: 'token', authorizationCode: 'code' })
  const proof = (await load().askProvider('apple'))!
  expect(proof).toMatchObject({ provider: 'apple', id_token: 'token', authorization_code: 'code' })
  expect(proof.nonce).toMatch(/^[0-9a-f]{64}$/)
  expect(mockApple.mock.calls[0][0].nonce).toBe(hex(proof.nonce))
})

it('leaving Apple is no error, and anything else there is one', async () => {
  mockApple.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ERR_REQUEST_CANCELED' })).mockRejectedValueOnce(new Error('x'))
  expect(await load().askProvider('apple')).toBeNull()
  await expect(load().askProvider('apple')).rejects.toMatchObject({ name: 'SocialSignInError' })
})

describe('Google', () => {
  const answering = (more: (ask: URLSearchParams) => string) => mockOpen.mockImplementation(async (url: string) => ({ type: 'success', url: `${BACK}?${more(new URL(url).searchParams)}` }))

  it('takes the code to Google with the verifier and no secret', async () => {
    answering((ask) => `state=${ask.get('state')}&code=c%2F1`)
    mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id_token: 'token' }) })
    const proof = (await load().askProvider('google'))!
    expect(proof).toEqual({ provider: 'google', id_token: 'token', nonce: expect.stringMatching(/^[0-9a-f]{64}$/) })
    const [url, back] = mockOpen.mock.calls[0]
    const ask = new URL(url).searchParams
    expect(back).toBe(BACK)
    expect(Object.fromEntries(ask)).toMatchObject({ client_id: '1-abc.apps.googleusercontent.com', redirect_uri: BACK, response_type: 'code', code_challenge_method: 'S256', nonce: hex(proof.nonce) })
    const sent = new URLSearchParams(mockFetch.mock.calls[0][1].body)
    expect(sent.get('code')).toBe('c/1')
    expect(sent.has('client_secret')).toBe(false)
    expect(createHash('sha256').update(sent.get('code_verifier')!).digest('base64url')).toBe(ask.get('code_challenge'))
  })

  it('takes no code that answers another question', async () => {
    answering(() => 'state=theirs&code=c')
    await expect(load().askProvider('google')).rejects.toMatchObject({ name: 'SocialSignInError' })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('leaving the window or saying no there is no error', async () => {
    mockOpen.mockResolvedValueOnce({ type: 'cancel' })
    expect(await load().askProvider('google')).toBeNull()
    answering((ask) => `state=${ask.get('state')}&error=access_denied`)
    expect(await load().askProvider('google')).toBeNull()
  })
})
