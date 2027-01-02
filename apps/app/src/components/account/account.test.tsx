import '../../testing/phoneSwitchOn'
import { TextInput } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'

process.env.EXPO_PUBLIC_CLOUD_SERVER_URL = 'https://cloud.lyftr.local'

const mockRouter = { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: () => true }
let mockParams: Record<string, string> = {}
jest.mock('expo-router', () => ({ router: mockRouter, useLocalSearchParams: () => mockParams, useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]), useNavigation: () => ({ addListener: () => () => {} }) }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: require('react-native').View }))
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
const mockAccount = { signIn: jest.fn(), register: jest.fn(), signOut: jest.fn(), deleteAccount: jest.fn(), now: jest.fn(), social: jest.fn(), signInMethods: jest.fn(), setPassword: jest.fn(), changeEmail: jest.fn() }
let mockAskable: string[] = []
const mockAsk = jest.fn()
jest.mock('../../lib/socialSignIn', () => ({ get askable() { return mockAskable }, askProvider: (p: string) => mockAsk(p) }))
// Apple's button is the system's own view, which a test cannot press.
jest.mock('./AppleButton', () => {
  const { Pressable, Text } = require('react-native')
  return { AppleButton: ({ onPress }: { onPress: () => void }) => <Pressable accessibilityRole="button" onPress={onPress}><Text>Continue with Apple</Text></Pressable> }
})
jest.mock('expo-font', () => ({ useFonts: () => [true] }))
jest.mock('../../lib/phoneAccount', () => {
  const { create } = require('zustand')
  return { phoneAccount: { use: create(() => ({})), ...mockAccount } }
})
let mockNoConnection = false
let mockInfo: Record<string, unknown> = {}
let mockInfoAsked = true
const mockAskInfo = jest.fn()
const mockForgot = jest.fn()
const mockReset = jest.fn()
jest.mock('../../lib/hostedAccount', () => ({
  useNoConnection: () => ({ none: mockNoConnection, asking: false, again: () => {} }),
  useHostedInfo: () => (mockInfoAsked ? mockInfo : null), askHostedInfo: () => mockAskInfo(), forgotPassword: (email: string) => mockForgot(email), resetPassword: (ask: unknown) => mockReset(ask),
}))
const mockErase = jest.fn()
const mockSaveFile = jest.fn()
jest.mock('../../lib/backupFiles', () => ({ backupFiles: { erase: () => mockErase(), save: () => mockSaveFile() } }))
let mockUnsent = { waiting: 0, refused: 0 }
let mockSettings: Record<string, unknown> = {}
const mockSave = jest.fn(async () => ({}))
const mockPrograms = jest.fn(async () => [] as unknown[])
jest.mock('../../phone', () => ({
  phone: {
    find: jest.fn(async () => null), start: jest.fn(), rest: jest.fn(), erase: jest.fn(), info: {},
    sync: { person: async () => null, state: async () => ({ account: 'cloud|9', partial: false, at: null, ...mockUnsent }) },
    backend: () => ({ userAPI: { getSettings: async () => mockSettings, updateSettings: mockSave }, programAPI: { list: mockPrograms } }),
  },
}))

const { useAuthStore } = require('../../lib/lyftr') as typeof import('../../lib/lyftr')
const { phoneAccount } = require('../../lib/phoneAccount') as typeof import('../../lib/phoneAccount')
const { useAppleLeft } = require('../../lib/leavePhone') as typeof import('../../lib/leavePhone')
const { SignIn, CreateAccount, ForgotPassword, Account, SetPassword } = require('./AccountPages') as typeof import('./AccountPages')
const ChangeAccountEmail = require('../../../app/(tabs)/settings/account/change-email').default as () => React.JSX.Element
const ChangeAccountPassword = require('../../../app/(tabs)/settings/account/change-password').default as () => React.JSX.Element

const NONE = { session: 'none', email: null, deleting: false, isHydrated: true, at: null, waiting: 0, refused: 0, photos: 0, photosRefused: 0, photosOn: false, problem: null }
const account = (more: object = {}) => phoneAccount!.use.setState({ ...NONE, ...more } as never)
const refusal = (status: number, code: string) => Object.assign(new Error(code), { isAxiosError: true, response: { status, data: { error: code, code } } })
const other = () => Object.assign(new Error('other'), { name: 'OtherAccountError' })
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text)
// The last one: a sheet's button stands after the row that opened it.
const press = (name: string | RegExp) => act(async () => { await fireEvent.press(screen.getAllByRole('button', { name }).at(-1)!) })
const enterPhone = jest.fn(async () => {})

beforeAll(async () => { await i18n.changeLanguage('en') })
beforeEach(async () => {
  jest.clearAllMocks()
  for (const call of [...Object.values(mockAccount), mockForgot, mockReset]) call.mockReset().mockResolvedValue(true)
  mockParams = {}
  mockAskable = []
  mockInfoAsked = true
  mockAskInfo.mockReset().mockImplementation(async () => mockInfo)
  mockAsk.mockReset()
  mockAccount.signInMethods.mockResolvedValue({ password: true, social: [] })
  mockInfo = { registration_open: true, password_reset: true }
  mockErase.mockReset().mockResolvedValue(undefined)
  mockUnsent = { waiting: 0, refused: 0 }
  mockSettings = { onboarded_at: null }
  mockPrograms.mockResolvedValue([])
  mockNoConnection = false
  await mockAsyncStorage.clear()
  account()
  useAuthStore.setState({ isAuthenticated: true, place: 'phone', phoneData: false, enterPhone })
})

describe('sign in', () => {
  it('from Settings goes to the account, from Welcome into the app', async () => {
    const page = await render(<SignIn />)
    await type('Email', ' a@lyftr.local ')
    await type('Password', 'word12345')
    await press('Sign in')
    expect(mockAccount.signIn).toHaveBeenCalledWith('a@lyftr.local', 'word12345')
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/settings/account')
    expect(enterPhone).not.toHaveBeenCalled()
    await page.unmount()

    useAuthStore.setState({ isAuthenticated: false, place: null })
    await render(<SignIn />)
    await type('Email', 'a@lyftr.local')
    await type('Password', 'word12345')
    await press('Sign in')
    expect(enterPhone).toHaveBeenCalledTimes(1)
  })

  it('says a wrong password under the field, and no answer as a connection', async () => {
    mockAccount.signIn.mockRejectedValueOnce(refusal(401, 'INVALID_CREDENTIALS')).mockRejectedValueOnce(new Error('Network Error'))
    await render(<SignIn />)
    await type('Email', 'a@lyftr.local')
    await type('Password', 'word12345')
    await press('Sign in')
    expect(screen.getByText('Invalid email or password.')).toBeTruthy()
    await press('Sign in')
    expect(screen.getByText('No answer. Check your connection and try again.')).toBeTruthy()
    expect(mockRouter.dismissTo).not.toHaveBeenCalled()
  })

  describe('from Welcome', () => {
    const signIn = async () => {
      await render(<SignIn />)
      await type('Email', 'b@lyftr.local')
      await type('Password', 'word12345')
      await press('Sign in')
    }
    beforeEach(() => { useAuthStore.setState({ isAuthenticated: false, place: null }) })

    it('an account with a plan skips the questions, one without gets them', async () => {
      mockPrograms.mockResolvedValueOnce([{ id: 1 }])
      await signIn()
      expect(mockSave).toHaveBeenCalledWith({ onboarding_done: true })
      expect(enterPhone).toHaveBeenCalledTimes(1)
      mockSave.mockClear()
      await press('Sign in')
      expect(mockSave).not.toHaveBeenCalled()
    })

    it('does not go in with half of the account', async () => {
      mockAccount.signIn.mockResolvedValueOnce(false)
      await signIn()
      expect(enterPhone).not.toHaveBeenCalled()
      expect(screen.getByText('No answer. Check your connection and try again.')).toBeTruthy()
    })

    it("removes what another account left when that account has all of it", async () => {
      mockAccount.signIn.mockRejectedValueOnce(other())
      await signIn()
      expect(mockErase).toHaveBeenCalledTimes(1)
      expect(mockAccount.signIn).toHaveBeenCalledTimes(2)
      expect(enterPhone).toHaveBeenCalledTimes(1)
    })

    it('asks first when it has not, and removes nothing on Cancel', async () => {
      mockUnsent = { waiting: 2, refused: 1 }
      mockAccount.signIn.mockRejectedValueOnce(other())
      await signIn()
      expect(screen.getByText('3 changes are not in that account yet')).toBeTruthy()
      await press('Cancel')
      expect(mockErase).not.toHaveBeenCalled()
      expect(enterPhone).not.toHaveBeenCalled()
    })

    it('says that there is no connection', async () => {
      mockNoConnection = true
      await render(<SignIn />)
      expect(screen.getByText(i18n.t('account.offline'))).toBeTruthy()
    })
  })

  it('from Settings, where the account may be gone, another one needs a cleared phone first', async () => {
    account({ session: 'ended', email: 'a@lyftr.local', deleting: true })
    mockAccount.signIn.mockRejectedValueOnce(other())
    await render(<SignIn />)
    await type('Email', 'b@lyftr.local')
    await type('Password', 'word12345')
    await press('Sign in')
    expect(screen.queryByText(i18n.t('account.notThisOne'))).toBeNull()
    expect(screen.getByText(/Clear this phone first/)).toBeTruthy()
  })

  it('from Settings another account needs a sign-out first', async () => {
    mockAccount.signIn.mockRejectedValueOnce(other())
    await render(<SignIn />)
    await type('Email', 'b@lyftr.local')
    await type('Password', 'word12345')
    await press('Sign in')
    expect(screen.getByText('That is another account. Sign out first to use it.')).toBeTruthy()
    expect(mockErase).not.toHaveBeenCalled()
  })

  it('offers no reset where the service cannot send mail', async () => {
    mockInfo = { registration_open: true }
    await render(<SignIn />)
    expect(screen.queryByText('Forgot password?')).toBeNull()
  })

  it('after the session ended has the address filled in', async () => {
    account({ session: 'ended', email: 'a@lyftr.local' })
    await render(<SignIn />)
    expect(screen.getByRole('heading', { name: 'Sign in again' })).toBeTruthy()
    expect(screen.getByDisplayValue('a@lyftr.local')).toBeTruthy()
  })
})

describe('create account', () => {
  it('asks for the terms only where there are some, and says a taken address under it', async () => {
    mockInfo = { registration_open: true, terms_url: 'https://lyftr.local/t', privacy_url: 'https://lyftr.local/p' }
    mockAccount.register.mockRejectedValueOnce(refusal(409, 'EMAIL_TAKEN'))
    await render(<CreateAccount />)
    await type('Email', 'a@lyftr.local')
    await type('Password', 'word12345')
    await press('Create account')
    expect(mockAccount.register).not.toHaveBeenCalled()
    await act(async () => { await fireEvent.press(screen.getByRole('checkbox')) })
    await press('Create account')
    expect(mockAccount.register).toHaveBeenCalledWith('a@lyftr.local', 'word12345', { inviteCode: undefined, consent: true })
    expect(screen.getByText(i18n.t('errors.api.codes.EMAIL_TAKEN'))).toBeTruthy()
  })

  it('keeps its button live and goes to what is missing', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus').mockImplementation(() => {})
    const went = () => (focus.mock.contexts.at(-1) as unknown as { props: { id: string } }).props.id
    await render(<CreateAccount />)
    await press('Create account')
    expect(went()).toBe('account-email')
    await type('Email', 'a@lyftr.local')
    await press('Create account')
    expect(went()).toBe('account-new-password')
    expect(mockAccount.register).not.toHaveBeenCalled()
    focus.mockRestore()
  })

  it('makes the account once when only what follows failed', async () => {
    useAuthStore.setState({ isAuthenticated: false, place: null })
    mockAccount.register.mockResolvedValueOnce(false)
    await render(<CreateAccount />)
    await type('Email', 'a@lyftr.local')
    await type('Password', 'word12345')
    await press('Create account')
    await press('Create account')
    expect(mockAccount.register).toHaveBeenCalledTimes(1)
    expect(mockAccount.signIn).toHaveBeenCalledWith('a@lyftr.local', 'word12345')
    expect(enterPhone).toHaveBeenCalledTimes(1)
  })

  it('says so when no new accounts are taken', async () => {
    mockInfo = { registration_open: false }
    await render(<CreateAccount />)
    expect(screen.getByText('New accounts are not open right now.')).toBeTruthy()
    expect(screen.queryByLabelText('Password')).toBeNull()
  })
})

describe.each([['no /info', null], ['an older /info', { registration_open: true }]])('a refused invite code with %s', (_name, held) => {
  beforeEach(() => { mockInfoAsked = held !== null; mockInfo = held ?? {} })

  it('shows the field with what the service said, and sends the code', async () => {
    mockAccount.register.mockRejectedValueOnce(refusal(403, 'INVITE_CODE_INVALID'))
    await render(<CreateAccount />)
    await type('Email', 'a@lyftr.local')
    await type('Password', 'word12345')
    await press('Create account')
    expect(screen.getByText("That invite code isn't valid.")).toBeTruthy()
    expect(mockAskInfo).toHaveBeenCalledTimes(1)
    await type('Invite code', 'welcome')
    await press('Create account')
    expect(mockAccount.register).toHaveBeenLastCalledWith('a@lyftr.local', 'word12345', { inviteCode: 'welcome', consent: undefined })
  })

  it('a provider\'s sign-up asks for the code', async () => {
    mockAskable = ['google']
    mockInfo = { ...mockInfo, social: ['google'] }
    mockInfoAsked = true
    mockAsk.mockResolvedValue({ provider: 'google', id_token: 'x.y.z' })
    useAuthStore.setState({ isAuthenticated: false, place: null })
    mockAccount.social.mockRejectedValueOnce(refusal(403, 'INVITE_CODE_INVALID'))
    await render(<CreateAccount />)
    await press(/Google/)
    await type('Invite code', 'welcome')
    await press('Create account')
    expect(mockAccount.social).toHaveBeenLastCalledWith({ provider: 'google', id_token: 'x.y.z', consent: undefined, invite_code: 'welcome' })
  })
})

describe('forgot password', () => {
  const toCode = async () => {
    mockParams = { email: 'a@lyftr.local' }
    await render(<ForgotPassword />)
    await press('Mail me a code')
    expect(mockForgot).toHaveBeenCalledWith('a@lyftr.local')
  }

  it('takes the code as people type it, and signs in with the new password', async () => {
    await toCode()
    await type('Code from the mail', ' abcde 12345')
    await type('New password', 'newword12')
    await press('Save and sign in')
    expect(mockReset).toHaveBeenCalledWith({ email: 'a@lyftr.local', code: 'ABCDE-12345', new_password: 'newword12' })
    expect(mockAccount.signIn).toHaveBeenCalledWith('a@lyftr.local', 'newword12')
  })

  it('does not spend the code twice when only the sign-in failed', async () => {
    mockAccount.signIn.mockRejectedValueOnce(new Error('Network Error'))
    await toCode()
    await type('Code from the mail', 'ABCDE-12345')
    await type('New password', 'newword12')
    await press('Save and sign in')
    await press('Save and sign in')
    expect(mockReset).toHaveBeenCalledTimes(1)
    expect(mockAccount.signIn).toHaveBeenCalledTimes(2)
  })

  it('says a wrong code under the code', async () => {
    mockReset.mockRejectedValueOnce(refusal(400, 'RESET_CODE_INVALID'))
    await toCode()
    await type('Code from the mail', 'ABCDE-12345')
    await type('New password', 'newword12')
    await press('Save and sign in')
    expect(screen.getByText(i18n.t('errors.api.codes.RESET_CODE_INVALID'))).toBeTruthy()
    expect(mockAccount.signIn).not.toHaveBeenCalled()
  })
})

describe('forgot password where the mail holds a link', () => {
  beforeEach(() => { mockInfo = { registration_open: true, password_reset: 'link' } })
  const send = async () => {
    mockParams = { email: 'a@lyftr.local' }
    await render(<ForgotPassword />)
    await press('Mail me a link')
    expect(mockForgot).toHaveBeenCalledWith('a@lyftr.local')
  }

  it('asks for no code, and leads from Welcome to sign-in', async () => {
    useAuthStore.setState({ isAuthenticated: false, place: null })
    await send()
    expect(screen.getByText(i18n.t('account.forgot.linkSent', { email: 'a@lyftr.local' }))).toBeTruthy()
    expect(screen.queryByLabelText('Code from the mail')).toBeNull()
    expect(screen.queryByText('I have a code')).toBeNull()
    await press('Mail me another link')
    expect(mockForgot).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Another link is on its way.')).toBeTruthy()
    await press('Sign in')
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { email: 'a@lyftr.local' } })
    expect(mockReset).not.toHaveBeenCalled()
  })

  it('leads from Settings back to the account', async () => {
    await send()
    await press('Done')
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/settings/account')
  })
})

describe('a first password without a provider this build can ask', () => {
  it.each([['link', 'Mail me a link'], [true, 'Mail me a code']] as const)('goes by mail where the service has password_reset %s', async (password_reset, button) => {
    mockInfo = { registration_open: true, password_reset }
    account({ session: 'in', email: 'a@lyftr.local' })
    await render(<SetPassword />)
    await press(button)
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/settings/account/forgot', params: { email: 'a@lyftr.local' } })
  })

  it('offers nothing where the service cannot send mail', async () => {
    mockInfo = { registration_open: true }
    account({ session: 'in', email: 'a@lyftr.local' })
    await render(<SetPassword />)
    expect(screen.getByText(i18n.t('account.social.noMail'))).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Mail me/ })).toBeNull()
  })
})

describe('what the service could not do is said in its own words', () => {
  it.each(['PASSWORD_NOT_CHANGED', 'PASSWORD_CHANGE_UNSURE', 'SIGN_IN_UNAVAILABLE'])('a new password: %s', async (code) => {
    account({ session: 'in', email: 'a@lyftr.local' })
    mockAccount.setPassword.mockRejectedValueOnce(refusal(503, code))
    await render(<ChangeAccountPassword />)
    await type('Current password', 'old password')
    await type('New password', 'a new password')
    await type('Confirm new password', 'a new password')
    await press(i18n.t('settings.account.password.submit'))
    expect(screen.getByText(i18n.t(`errors.api.codes.${code}` as 'errors.api.codes.PASSWORD_NOT_CHANGED'))).toBeTruthy()
    // The form stays for another try.
    expect(screen.getByLabelText('Current password')).toBeTruthy()
  })

  it('a sign-in while the passwords cannot be asked', async () => {
    useAuthStore.setState({ isAuthenticated: false, place: null })
    mockAccount.signIn.mockRejectedValueOnce(refusal(503, 'SIGN_IN_UNAVAILABLE'))
    await render(<SignIn />)
    await type('Email', 'a@lyftr.local')
    await type('Password', 'word12345')
    await press('Sign in')
    expect(screen.getByText(i18n.t('errors.api.codes.SIGN_IN_UNAVAILABLE'))).toBeTruthy()
  })
})

describe('the account page', () => {
  it('changes the email and the password of somebody who has one', async () => {
    account({ session: 'in', email: 'a@lyftr.local' })
    const page = await render(<Account />)
    await press(/^Email/)
    expect(mockRouter.push).toHaveBeenCalledWith('/settings/account/change-email')
    await press(/^Password/)
    expect(mockRouter.push).toHaveBeenCalledWith('/settings/account/change-password')
    await page.unmount()

    mockAccount.changeEmail.mockResolvedValue({ email: 'b@lyftr.local' })
    const email = await render(<ChangeAccountEmail />)
    await type('New email', 'b@lyftr.local')
    await type('Current password', 'old password')
    await press(i18n.t('settings.account.email.submit'))
    expect(mockAccount.changeEmail).toHaveBeenCalledWith('b@lyftr.local', 'old password')
    await email.unmount()

    await render(<ChangeAccountPassword />)
    await type('Current password', 'old password')
    await type('New password', 'a new password')
    await type('Confirm new password', 'a new password')
    await press(i18n.t('settings.account.password.submit'))
    expect(mockAccount.setPassword).toHaveBeenCalledWith('a new password', { current_password: 'old password' })
  })

  it('sign out clears the phone, and says so', async () => {
    account({ session: 'in', email: 'a@lyftr.local' })
    await render(<Account />)
    await press(/^Sign out/)
    expect(screen.getByText(i18n.t('account.signOut.text'))).toBeTruthy()
    await press('Sign out')
    await waitFor(() => expect(mockErase).toHaveBeenCalledTimes(1))
  })

  it('sign out with changes not sent waits for them when asked, and then goes by itself', async () => {
    account({ session: 'in', email: 'a@lyftr.local', waiting: 3 })
    await render(<Account />)
    await press(/^Sign out/)
    expect(screen.getByText('3 changes are not in your account yet')).toBeTruthy()
    await press('Back up, then sign out')
    expect(screen.getByText(i18n.t('account.signOut.waitingNow'))).toBeTruthy()
    expect(mockErase).not.toHaveBeenCalled()
    await act(async () => account({ session: 'in', email: 'a@lyftr.local' }))
    await waitFor(() => expect(mockErase).toHaveBeenCalledTimes(1))
  })

  it.each([
    ['the session ended', { session: 'ended', waiting: 1 }, 'Sign in again'],
    ['the account takes no more', { session: 'in', waiting: 1, problem: 'full' }, 'Save a copy'],
    ['some were refused', { session: 'in', refused: 1 }, 'Save a copy'],
  ])('sign out with changes that cannot be sent as %s offers another way', async (_why, state, way) => {
    account({ email: 'a@lyftr.local', ...state })
    await render(<Account />)
    await press(/^Sign out/)
    expect(screen.queryByRole('button', { name: 'Back up, then sign out' })).toBeNull()
    expect(screen.getAllByRole('button', { name: way }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Sign out anyway' })).toBeTruthy()
  })

  // This phone hears the same when the account was deleted on another one.
  it.each([0, 2])('sign out after the session ended promises nothing back and offers a file, %i not sent', async (waiting) => {
    account({ session: 'ended', email: 'a@lyftr.local', waiting })
    await render(<Account />)
    await press(/^Sign out/)
    expect(screen.queryByText(i18n.t('account.signOut.text'))).toBeNull()
    if (!waiting) expect(screen.getByText(i18n.t('account.maybeGone.clearText'))).toBeTruthy()
    await press('Save a copy')
    expect(mockSaveFile).toHaveBeenCalledTimes(1)
    expect(mockErase).not.toHaveBeenCalled()
  })

  it.each([
    ['only a photo is left', { session: 'in', refused: 1, photos: 1, photosRefused: 1 }, false],
    ['other changes are left too', { session: 'in', refused: 2, photos: 1, photosRefused: 1 }, true],
    ['the session ended', { session: 'ended', waiting: 1, photos: 1 }, true],
  ])('sign out says that a photo is lost when %s, and offers a file only for what it holds', async (_why, state, file) => {
    account({ email: 'a@lyftr.local', photosOn: true, ...state })
    await render(<Account />)
    await press(/^Sign out/)
    expect(screen.getAllByText(i18n.t('account.signOut.photos', { count: 1 }))).toHaveLength(1)
    expect(!!screen.queryByRole('button', { name: 'Save a copy' })).toBe(file)
    expect(screen.getByRole('button', { name: 'Sign out anyway' })).toBeTruthy()
  })

  it('a photo the account would not take can be sent again', async () => {
    account({ session: 'in', email: 'a@lyftr.local', refused: 1, photos: 1, photosRefused: 1, photosOn: true })
    await render(<Account />)
    await press('Back up now')
    expect(mockAccount.now).toHaveBeenCalled()
  })

  it('promises nothing and warns while the sign-in could not be read', async () => {
    account({ session: 'none', isHydrated: false, at: new Date().toISOString() })
    await render(<Account />)
    expect(screen.queryByText('Your account keeps everything')).toBeNull()
    expect(screen.queryByText(/^Backed up/)).toBeNull()
    await press(/^Sign out/)
    expect(screen.queryByText(/^Everything is in your account/)).toBeNull()
    expect(screen.getByText(/sign-in could not be read/)).toBeTruthy()
    // The one is the row of the page: the sheet offers no plain sign-out.
    expect(screen.getAllByRole('button', { name: 'Sign out' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Sign out anyway' })).toBeTruthy()
    expect(mockErase).not.toHaveBeenCalled()
  })

  it('leaves an account nobody else is let into when the phone cannot be cleared', async () => {
    const logout = jest.fn(async () => {})
    useAuthStore.setState({ logout })
    mockErase.mockRejectedValueOnce(new Error('locked'))
    account({ session: 'in', email: 'a@lyftr.local' })
    await render(<Account />)
    await press(/^Sign out/)
    await press('Sign out')
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1))
  })

  it('deletes with the password only, and stays when it is wrong', async () => {
    account({ session: 'in', email: 'a@lyftr.local' })
    mockAccount.deleteAccount.mockRejectedValueOnce(refusal(400, 'CURRENT_PASSWORD_INCORRECT'))
    await render(<Account />)
    await press('Delete account')
    await type('Current password', 'wrong')
    await press('Delete account')
    expect(mockAccount.deleteAccount).toHaveBeenCalledWith({ current_password: 'wrong' })
    expect(mockErase).not.toHaveBeenCalled()
    await type('Current password', 'word12345')
    await press('Delete account')
    await waitFor(() => expect(mockErase).toHaveBeenCalledTimes(1))
  })

  describe('when the account may be gone', () => {
    beforeEach(() => { account({ session: 'ended', email: 'a@lyftr.local', deleting: true }) })

    it('says so, promises nothing back, and clears the phone only when asked twice', async () => {
      await render(<Account />)
      expect(screen.getByText('Your account may already be deleted.')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Sign in again' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: /^Sign out/ })).toBeNull()
      expect(mockErase).not.toHaveBeenCalled()
      await press('Clear this phone')
      expect(screen.getByText(/this is the only copy/)).toBeTruthy()
      await press('Cancel')
      expect(mockErase).not.toHaveBeenCalled()
      await press('Clear this phone')
      await press('Clear this phone')
      await waitFor(() => expect(mockErase).toHaveBeenCalledTimes(1))
    })

    it('nor does the sign-out before the session has ended', async () => {
      account({ session: 'in', email: 'a@lyftr.local', deleting: true })
      await render(<Account />)
      await press(/^Sign out/)
      expect(screen.queryByText(i18n.t('account.signOut.text'))).toBeNull()
      expect(screen.getByText(/this is the only copy/)).toBeTruthy()
    })
  })

  it.each([
    ['changes wait', { session: 'in', waiting: 2 }],
    ['the server refused one', { session: 'in', refused: 1 }],
    ['the session has ended', { session: 'ended', problem: 'session' }],
  ])('does not promise that the account keeps everything while %s', async (_, state) => {
    account({ email: 'a@lyftr.local', ...state })
    await render(<Account />)
    expect(screen.getByRole('button', { name: /^Sign out/ })).toBeTruthy()
    expect(screen.queryByText('Your account keeps everything')).toBeNull()
  })

  it('a delete refused for an ended session closes the question and offers signing in', async () => {
    account({ session: 'in', email: 'a@lyftr.local' })
    mockAccount.deleteAccount.mockImplementationOnce(async () => {
      account({ session: 'ended', email: 'a@lyftr.local', problem: 'session' })
      throw refusal(401, 'SESSION_INVALID')
    })
    await render(<Account />)
    await press('Delete account')
    await type('Current password', 'Made-up-pass-1234')
    await press('Delete account')
    await waitFor(() => expect(screen.queryByLabelText('Current password')).toBeNull())
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(screen.getByText('To delete the account, sign in again first.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeTruthy()
  })

  it('after the session ended offers to sign in again and no delete', async () => {
    account({ session: 'ended', email: 'a@lyftr.local', problem: 'session' })
    await render(<Account />)
    expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull()
    await press('Sign in again')
    expect(mockRouter.push).toHaveBeenCalledWith('/settings/account/sign-in')
  })
})

describe('with a provider', () => {
  const token = (email: string) => `h.${btoa(JSON.stringify({ email }))}.s`
  const proof = { provider: 'google', id_token: token('g@lyftr.local'), nonce: 'n' }
  const exists = (...methods: string[]) => {
    const error = refusal(409, 'SOCIAL_ACCOUNT_EXISTS')
    Object.assign(error.response.data, { params: { methods } })
    return error
  }
  beforeEach(() => {
    mockAskable = ['google']
    mockInfo = { ...mockInfo, social: ['google'], terms_url: 'https://t.local', privacy_url: 'https://p.local' }
    mockAsk.mockResolvedValue(proof)
    useAuthStore.setState({ isAuthenticated: false, place: null })
  })

  it.each([['this build cannot ask', [], ['google']], ['the service does not take', ['google'], []], ['an older service does not know', ['google'], undefined]])(
    'no button for one %s', async (_, can, taken) => {
      mockAskable = can
      mockInfo = { ...mockInfo, social: taken }
      await render(<SignIn />)
      expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    })

  it('leaving the provider says nothing; a failure there and no signal each say theirs', async () => {
    mockAsk.mockResolvedValueOnce(null)
      .mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'SocialSignInError' }))
      .mockRejectedValueOnce(new TypeError('Network request failed'))
    await render(<SignIn />)
    await press('Continue with Google')
    expect(screen.queryByRole('alert')).toBeNull()
    await press('Continue with Google')
    expect(screen.getByText(i18n.t('account.social.failed'))).toBeTruthy()
    await press('Continue with Google')
    expect(screen.getByText(i18n.t('account.noAnswer'))).toBeTruthy()
    expect(mockAccount.social).not.toHaveBeenCalled()
    expect(enterPhone).not.toHaveBeenCalled()
  })

  it('makes no account before the person agreed, and asks the provider once', async () => {
    mockAccount.social.mockRejectedValueOnce(refusal(422, 'CONSENT_REQUIRED'))
    await render(<SignIn />)
    await press('Continue with Google')
    expect(screen.getByText('This makes an account for g@lyftr.local.')).toBeTruthy()
    await press('Create account')
    expect(mockAccount.social).toHaveBeenCalledTimes(1)
    await act(async () => { await fireEvent.press(screen.getByRole('checkbox')) })
    await press('Create account')
    expect(mockAccount.social).toHaveBeenLastCalledWith({ ...proof, consent: true, invite_code: undefined })
    expect(mockAsk).toHaveBeenCalledTimes(1)
    expect(enterPhone).toHaveBeenCalledTimes(1)
  })

  // Apple's token signs in once: a second sheet is what a refusal after it costs.
  it.each([['google', 'Continue with Google'], ['apple', 'Continue with Apple']])(
    'on Create account asks for the tick before %s is opened', async (provider, button) => {
      mockAskable = [provider]
      mockInfo = { ...mockInfo, social: [provider] }
      await render(<CreateAccount />)
      await press(button)
      expect(screen.getByText(i18n.t('errors.api.codes.CONSENT_REQUIRED'))).toBeTruthy()
      expect(mockAsk).not.toHaveBeenCalled()
      expect(mockAccount.social).not.toHaveBeenCalled()
      await act(async () => { await fireEvent.press(screen.getByRole('checkbox')) })
      expect(screen.queryByText(i18n.t('errors.api.codes.CONSENT_REQUIRED'))).toBeNull()
      await press(button)
      expect(mockAsk).toHaveBeenCalledTimes(1)
      expect(mockAccount.social).toHaveBeenCalledWith({ ...proof, consent: true, invite_code: undefined })
    })

  it('asks for no tick where there are no terms, and none on Sign in', async () => {
    mockInfo = { ...mockInfo, terms_url: undefined, privacy_url: undefined }
    const page = await render(<CreateAccount />)
    await press('Continue with Google')
    expect(mockAsk).toHaveBeenCalledTimes(1)
    await page.unmount()

    mockInfo = { ...mockInfo, terms_url: 'https://t.local', privacy_url: 'https://p.local' }
    await render(<SignIn />)
    await press('Continue with Google')
    expect(mockAsk).toHaveBeenCalledTimes(2)
  })

  it('an answer given on the form is not asked for again', async () => {
    await render(<CreateAccount />)
    await act(async () => { await fireEvent.press(screen.getByRole('checkbox')) })
    await press('Continue with Google')
    expect(mockAccount.social).toHaveBeenCalledWith({ ...proof, consent: true, invite_code: undefined })
    expect(enterPhone).toHaveBeenCalledTimes(1)
  })

  it('joins an account that has a password with that password', async () => {
    mockAccount.social.mockRejectedValueOnce(exists('password')).mockRejectedValueOnce(refusal(401, 'INVALID_CREDENTIALS'))
    await render(<SignIn />)
    await press('Continue with Google')
    await type('Password', 'wrong-one')
    await press('Connect and sign in')
    expect(screen.getByText('Invalid email or password.')).toBeTruthy()
    await type('Password', 'word12345')
    await press('Connect and sign in')
    expect(mockAccount.social).toHaveBeenLastCalledWith({ ...proof, password: 'word12345' })
    expect(enterPhone).toHaveBeenCalledTimes(1)
  })

  it('a password that is forgotten is set by mail, and the new one joins', async () => {
    mockAccount.social.mockRejectedValueOnce(exists('password'))
    const page = await render(<SignIn />)
    await press('Continue with Google')
    await press('Forgot password?')
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/forgot', params: { email: 'g@lyftr.local', joins: '1' } })
    await page.unmount()

    mockParams = { email: 'g@lyftr.local', joins: '1' }
    await render(<ForgotPassword />)
    await press('Mail me a code')
    await type('Code from the mail', 'ABCDE-12345')
    await type('New password', 'word54321')
    await press('Save and sign in')
    expect(mockAccount.social).toHaveBeenLastCalledWith({ ...proof, password: 'word54321' })
    expect(mockAccount.signIn).not.toHaveBeenCalled()
  })

  it.each([['another of the same provider', ['password', 'google']], ['a provider this build cannot ask', ['apple']]])(
    'asks for no password that would not help: %s', async (_, methods) => {
      mockAccount.social.mockRejectedValueOnce(exists(...methods))
      await render(<SignIn />)
      await press('Continue with Google')
      expect(screen.queryByLabelText('Password')).toBeNull()
      expect(screen.getByRole('button', { name: 'Mail me a code' })).toBeTruthy()
    })

  describe('in Settings', () => {
    beforeEach(() => {
      useAuthStore.setState({ isAuthenticated: true, place: 'phone' })
      account({ session: 'in', email: 'g@lyftr.local' })
      mockAccount.signInMethods.mockResolvedValue({ password: false, social: [{ provider: 'google', email: 'g@lyftr.local', added_at: '' }] })
    })

    it('makes no new account for who signs in again', async () => {
      mockAccount.social.mockRejectedValueOnce(refusal(422, 'CONSENT_REQUIRED'))
      await render(<SignIn />)
      await press('Continue with Google')
      expect(screen.getByText(i18n.t('account.notThisOne'))).toBeTruthy()
      expect(screen.queryByRole('checkbox')).toBeNull()
    })

    it('sets a first password with a fresh sign-in', async () => {
      const page = await render(<Account />)
      await press(/^Set a password/)
      expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/settings/account/password', params: { with: 'google' } })
      await page.unmount()
      mockParams = { with: 'google' }
      await render(<SetPassword />)
      await type('New password', 'word12345')
      await press('Save with Google')
      expect(mockAccount.setPassword).toHaveBeenCalledWith('word12345', { social: proof })
      expect(mockRouter.dismissTo).toHaveBeenCalledWith('/settings/account')
    })

    it('deletes with a fresh sign-in; leaving that keeps the account', async () => {
      mockAsk.mockResolvedValueOnce(null)
      await render(<Account />)
      await press('Delete account')
      expect(screen.queryByLabelText('Current password')).toBeNull()
      await press('Delete account')
      await waitFor(() => expect(mockAsk).toHaveBeenCalledTimes(1))
      expect(mockAccount.deleteAccount).not.toHaveBeenCalled()
      await press('Delete account')
      await press('Delete account')
      await waitFor(() => expect(mockErase).toHaveBeenCalledTimes(1))
      expect(mockAccount.deleteAccount).toHaveBeenCalledWith({ social: proof })
    })

    describe('with Apple and a password', () => {
      beforeEach(() => {
        mockAskable = ['apple']
        mockInfo = { ...mockInfo, social: ['apple'] }
        mockAccount.signInMethods.mockResolvedValue({ password: true, social: [{ provider: 'apple', email: 'g@lyftr.local', added_at: '' }] })
      })

      it('erases at once when Apple was not told, and leaves the word about it to Welcome', async () => {
        mockAccount.deleteAccount.mockResolvedValue(false)
        await render(<Account />)
        await press('Delete account')
        await press('Delete account')
        await waitFor(() => expect(mockErase).toHaveBeenCalledTimes(1))
        expect(mockAsk).toHaveBeenCalledWith('apple')
        expect(useAppleLeft.getState().left).toBe(true)
        useAppleLeft.setState({ left: false })
      })

      it('asks Apple also when the page never heard what the service offers', async () => {
        mockInfoAsked = false
        await render(<Account />)
        await press('Delete account')
        expect(screen.queryByLabelText('Current password')).toBeNull()
        await press('Delete account')
        await waitFor(() => expect(mockAsk).toHaveBeenCalledWith('apple'))
      })
    })

    it('without an answer about the service says so, and tries again', async () => {
      mockInfoAsked = false
      mockAskInfo.mockRejectedValueOnce(new Error('no answer'))
      await render(<Account />)
      await press('Delete account')
      expect(screen.getByText(i18n.t('account.noAnswer'))).toBeTruthy()
      expect(screen.queryByText(i18n.t('account.deleteNeedsPassword'))).toBeNull()
      await press('Try again')
      await press('Delete account')
      await waitFor(() => expect(mockAccount.deleteAccount).toHaveBeenCalledWith({ social: proof }))
    })
  })

  describe('a proof the service has used up', () => {
    const fresh = { ...proof, id_token: `${proof.id_token}2`, nonce: 'n2' }
    const spent = () => refusal(401, 'SOCIAL_SIGN_IN_INVALID')
    const noAnswer = () => new Error('Network Error')

    it('after an answer that got lost: the provider is asked again, with what was said on the page', async () => {
      mockAccount.social.mockRejectedValueOnce(refusal(422, 'CONSENT_REQUIRED')).mockRejectedValueOnce(noAnswer()).mockRejectedValueOnce(spent())
      mockAsk.mockResolvedValueOnce(proof).mockResolvedValueOnce(fresh)
      await render(<SignIn />)
      await press('Continue with Google')
      await act(async () => { await fireEvent.press(screen.getByRole('checkbox')) })
      await press('Create account')
      expect(screen.getByText(i18n.t('account.noAnswer'))).toBeTruthy()
      await press('Create account')
      expect(mockAsk).toHaveBeenCalledTimes(2)
      expect(mockAccount.social).toHaveBeenLastCalledWith({ ...fresh, consent: true, invite_code: undefined })
      expect(enterPhone).toHaveBeenCalledTimes(1)
    })

    it('on the password page too, once a press, and leaving the provider keeps the page', async () => {
      mockAccount.social.mockRejectedValueOnce(exists('password')).mockRejectedValueOnce(spent()).mockRejectedValueOnce(spent())
      mockAsk.mockResolvedValueOnce(proof).mockResolvedValueOnce(null).mockResolvedValueOnce(fresh)
      await render(<SignIn />)
      await press('Continue with Google')
      await type('Password', 'word12345')
      await press('Connect and sign in')
      expect(screen.queryByRole('alert')).toBeNull()
      expect(screen.getByRole('button', { name: 'Connect and sign in' })).toBeTruthy()
      await press('Connect and sign in')
      expect(mockAccount.social).toHaveBeenLastCalledWith({ ...fresh, password: 'word12345' })
      expect(mockAsk).toHaveBeenCalledTimes(3)
      expect(enterPhone).toHaveBeenCalledTimes(1)
    })

    it('somebody else chosen then is not given the first one\'s answers', async () => {
      const else_ = { ...proof, id_token: token('other@lyftr.local') }
      mockAccount.social.mockRejectedValueOnce(refusal(422, 'CONSENT_REQUIRED')).mockRejectedValueOnce(spent()).mockRejectedValueOnce(refusal(422, 'CONSENT_REQUIRED'))
      mockAsk.mockResolvedValueOnce(proof).mockResolvedValueOnce(else_)
      await render(<SignIn />)
      await press('Continue with Google')
      await act(async () => { await fireEvent.press(screen.getByRole('checkbox')) })
      await press('Create account')
      expect(mockAccount.social).toHaveBeenLastCalledWith(else_)
      expect(screen.getByText('This makes an account for other@lyftr.local.')).toBeTruthy()
      expect(screen.getByRole('checkbox').props.accessibilityState.checked).toBe(false)
    })
  })
})
