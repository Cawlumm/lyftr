// The page behind the mailed link for a new password is the server's (backend/controllers/account_action.html).
// Its script is run here against a page made of plain objects.
import { readFileSync } from 'fs'
import { join } from 'path'
import { URL as NodeURL } from 'url'
import { runInNewContext } from 'vm'

const page = readFileSync(join(__dirname, '../../../../../backend/controllers/account_action.html'), 'utf8')
const script = /<script nonce="__NONCE__">([\s\S]*)<\/script>/.exec(page)![1]

type Answer = { status: number; body: object }
const answer = (status: number, body: object = {}): Answer => ({ status, body })
const works = answer(200, { data: { email: 's…@example.com' } })
const gone = answer(400, { code: 'RESET_CODE_INVALID' })

const settle = () => new Promise((done) => setTimeout(done, 0))

async function open(address: string, answers: (Answer | 'offline')[], { state = null as object | null, language = 'en-GB', old = false } = {}) {
  const elements: Record<string, any> = {}
  const $ = (id: string) => (elements[id] ??= {
    // As the markup has them.
    hidden: ['form', 'again', 'open'].includes(id), textContent: '', value: '', type: 'password', disabled: false,
    on: {} as Record<string, (e?: any) => void>,
    addEventListener(name: string, fn: () => void) { this.on[name] = fn },
    setAttribute(name: string, value: string) { this[name] = value },
    focus() {},
  })
  const url = new NodeURL(address, 'https://server.test')
  const history = { state, addresses: [] as string[], replaceState(next: object, _: string, path: string) { this.state = next; this.addresses.push(path) } }
  const sent: { path: string; body: any }[] = []
  const document = { getElementById: $, documentElement: { lang: 'en' }, title: '' }
  runInNewContext(script, {
    history, document,
    location: { search: url.search, pathname: url.pathname },
    navigator: { language },
    URLSearchParams: (globalThis as any).URLSearchParams,
    // A browser from before AbortSignal.timeout has the rest.
    AbortController, setTimeout, clearTimeout,
    AbortSignal: old ? {} : { timeout: () => undefined },
    fetch: async (path: string, init: { body: string }) => {
      sent.push({ path, body: JSON.parse(init.body) })
      const next = answers.shift()
      if (!next || next === 'offline') throw new Error('offline')
      return { ok: next.status < 300, status: next.status, json: async () => next.body }
    },
  })
  await settle()
  return {
    $, history, sent, document,
    save: async (password: string) => { $('password').value = password; $('form').on.submit({ preventDefault() {} }); await settle() },
  }
}

const link = '/account/action?mode=resetPassword&oobCode=the-code&lang=en'

it('takes the code out of the address at once and says whose password it is', async () => {
  const p = await open(link, [works])
  expect(p.history.addresses).toEqual(['/account/action'])
  expect(p.sent).toEqual([{ path: '/api/v1/auth/password/reset/check', body: { code: 'the-code' } }])
  expect(p.$('said').textContent).toBe('New password for s…@example.com')
  expect(p.$('form').hidden).toBe(false)
})

it('works in a browser without AbortSignal.timeout', async () => {
  const p = await open(link, [works, answer(200)], { old: true })
  expect(p.sent).toHaveLength(1)
  await p.save('a new password')
  expect(p.sent[1]!.body).toEqual({ code: 'the-code', new_password: 'a new password' })
})

it('still has the link when it is loaded again', async () => {
  const first = await open(link, [works])
  const again = await open('/account/action', [works], { state: first.history.state })
  expect(again.sent[0]!.body).toEqual({ code: 'the-code' })
  expect(again.$('form').hidden).toBe(false)
})

it('says at once that a used link does not work', async () => {
  const p = await open(link, [gone])
  expect(p.$('title').textContent).toBe("This link doesn't work")
  expect(p.$('said').textContent).toContain('Ask for a new link in the app')
  expect(p.$('form').hidden).toBe(true)
  expect(p.$('open').hidden).toBe(false)
})

it('says so for an address without a code, without asking', async () => {
  const p = await open('/account/action', [])
  expect(p.sent).toEqual([])
  expect(p.$('title').textContent).toBe("This link doesn't work")
})

it('offers to try again where the server could not be asked', async () => {
  const p = await open(link, ['offline', works])
  expect(p.$('again').hidden).toBe(false)
  expect(p.$('title').textContent).toBe('Set a new password')
  p.$('again').on.click()
  await settle()
  expect(p.$('form').hidden).toBe(false)
})

it('says once, under the field, that a password is too short', async () => {
  const p = await open(link, [works])
  await p.save('short')
  expect(p.$('error').textContent).toBe('Use at least 8 characters.')
  expect(p.$('rule').hidden).toBe(true)
  expect(p.$('password')['aria-invalid']).toBe('true')
  expect(p.$('said').textContent).not.toContain('8')
  expect(p.sent).toHaveLength(1)
})

it('saves, says so, and says it again after a reload', async () => {
  const p = await open(link, [works, answer(200, { data: { reset: true } })])
  await p.save('a new password')
  expect(p.sent[1]).toEqual({ path: '/api/v1/auth/password/reset', body: { code: 'the-code', new_password: 'a new password' } })
  expect(p.$('title').textContent).toBe('Password changed')
  expect(p.$('said').textContent).toBe('Every device is signed out. Open Lyftr and sign in with your new password.')
  expect(p.$('open').hidden).toBe(false)
  expect(JSON.stringify(p.history.state)).not.toContain('the-code')
  const again = await open('/account/action', [], { state: p.history.state })
  expect(again.$('title').textContent).toBe('Password changed')
})

it('is in the language of the link', async () => {
  const p = await open(link.replace('lang=en', 'lang=es'), [works])
  expect(p.document.documentElement.lang).toBe('es')
  expect(p.$('said').textContent).toBe('Contraseña nueva para s…@example.com')
})

it('answers a link of another kind as one that does not work', async () => {
  const p = await open(link.replace('resetPassword', 'verifyEmail'), [])
  expect(p.sent).toEqual([])
  expect(p.$('form').hidden).toBe(true)
})
