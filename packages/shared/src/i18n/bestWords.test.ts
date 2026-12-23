import en from './locales/en.json'
import es from './locales/es.json'

const words = (node: unknown): string[] =>
  typeof node === 'string' ? [node] : Object.values(node as Record<string, unknown>).flatMap(words)

// A lift past all before it is a "new best" (es: "marca"), on every screen.
it('never says PR or record', () => {
  expect(words(en).filter((w) => /\b(PRs?|records?)\b/i.test(w))).toEqual([])
  expect(words(es).filter((w) => /(^|\s)(PRs?|récords?)(?!\p{L})/iu.test(w))).toEqual([])
})
