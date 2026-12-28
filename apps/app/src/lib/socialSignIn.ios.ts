import * as Apple from 'expo-apple-authentication'
import Constants, { ExecutionEnvironment } from 'expo-constants'
import * as Crypto from 'expo-crypto'
import * as WebBrowser from 'expo-web-browser'
import type { SocialProof, SocialProvider } from '@lyftr/shared'

const googleClient = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? ''
// In Expo Go Apple's answer is for Expo Go, which our server refuses. Without the build setting the app
// has not got Apple's entitlement (app.config.js), and the button would only fail.
const apple = process.env.EXPO_PUBLIC_APPLE_SIGN_IN === '1' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient

export const askable: readonly SocialProvider[] = [...(apple ? ['apple' as const] : []), ...(googleClient ? ['google' as const] : [])]

export const askProvider = async (provider: SocialProvider): Promise<SocialProof | null> =>
  provider === 'apple' ? askApple() : askGoogle()

const failed = (why: string) => Object.assign(new Error(why), { name: 'SocialSignInError' })

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
const secret = () => hex(Crypto.getRandomBytes(32))
const sha256 = (text: string, encoding: Crypto.CryptoEncoding) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, { encoding })

async function askApple(): Promise<SocialProof | null> {
  const nonce = secret()
  try {
    const answer = await Apple.signInAsync({
      requestedScopes: [Apple.AppleAuthenticationScope.EMAIL],
      nonce: await sha256(nonce, Crypto.CryptoEncoding.HEX),
    })
    if (!answer.identityToken) throw failed('Apple gave no token')
    return { provider: 'apple', id_token: answer.identityToken, nonce, ...(answer.authorizationCode ? { authorization_code: answer.authorizationCode } : null) }
  } catch (error) {
    if ((error as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null
    throw failed(String((error as Error).message))
  }
}

const TOKEN_TIMEOUT_MS = 15_000

// The system's sign-in window with the code flow and PKCE, as Google's page for installed apps has it
// (developers.google.com/identity/protocols/oauth2/native-app). The way back is the client id turned
// round; the window itself catches it, so it is not a scheme of the app's. An iOS client has no secret.
async function askGoogle(): Promise<SocialProof | null> {
  const back = `${googleClient.split('.').reverse().join('.')}:/oauth2redirect`
  const [nonce, state, verifier] = [secret(), secret(), secret()]
  const challenge = (await sha256(verifier, Crypto.CryptoEncoding.BASE64)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const ask = new URLSearchParams({
    client_id: googleClient, redirect_uri: back, response_type: 'code', scope: 'openid email', prompt: 'select_account',
    code_challenge: challenge, code_challenge_method: 'S256', state, nonce: await sha256(nonce, Crypto.CryptoEncoding.HEX),
  })
  const seen = await WebBrowser.openAuthSessionAsync(`https://accounts.google.com/o/oauth2/v2/auth?${ask}`, back)
  if (seen.type !== 'success') return null
  const answer = new URLSearchParams(seen.url.split('?')[1]?.split('#')[0] ?? '')
  if (answer.get('state') !== state) throw failed('the answer is not to this question')
  if (answer.get('error') === 'access_denied') return null
  const code = answer.get('code')
  if (!code) throw failed(answer.get('error') ?? 'Google gave no code')

  const cut = new AbortController()
  const timer = setTimeout(() => cut.abort(), TOKEN_TIMEOUT_MS)
  try {
    // Without an answer this throws as any request without signal does.
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: googleClient, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: back }).toString(),
      signal: cut.signal,
    })
    const token = response.ok ? ((await response.json()) as { id_token?: string }).id_token : undefined
    if (!token) throw failed(`Google gave no token (${response.status})`)
    return { provider: 'google', id_token: token, nonce }
  } finally {
    clearTimeout(timer)
  }
}
