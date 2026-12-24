import file from './cases/foodOutside.json'
import { runCases, type CaseFile } from './cases/runner'
import {
  barcodeRefusal, keptProduct, productAnswer, productUrl, searchAnswer, searchRefusal, searchUrl, userAgent,
} from './foodOutside'

interface Input {
  kind: 'search' | 'barcode'
  q?: string
  code?: string
  lang: string
  limit?: number
  status: number
  body?: unknown
  text?: string
  fail?: boolean
}

// What the handler does around the two answers. The database's answer is played as Go plays it.
runCases(file as unknown as CaseFile<Input, unknown>, (i) => {
  const body = i.text ?? JSON.stringify(i.body) ?? ''
  const search = i.kind === 'search'
  const early = search ? searchRefusal(i.q ?? '') : barcodeRefusal(i.code!)
  if (early) return early
  const asked = { url: search ? searchUrl(i.q!, i.lang, i.limit) : productUrl(i.code!, i.lang), agent: userAgent('1.0') }
  if (i.fail) return { ...asked, status: 503, code: 'FOOD_DATABASE_UNREACHABLE' }
  const answer = search ? searchAnswer(i.status, body, i.lang) : productAnswer(i.status, body, i.lang)
  if ('code' in answer) return { ...asked, ...answer }
  return { ...asked, status: 200, data: answer }
})

// The kept part of a product must read as the whole answer did, in any language.
it.each((file.cases as unknown as { name: string; input: Input }[])
  .filter((c) => c.input.kind === 'barcode' && c.input.status === 200 && c.input.body)
  .map((c) => [c.name, c.input] as const))('keeps enough of "%s"', (_name, input) => {
  const body = JSON.stringify(input.body)
  for (const lang of ['en', 'es', 'fr']) {
    const whole = productAnswer(200, body, lang)
    if (!('code' in whole)) expect(productAnswer(200, keptProduct(body), lang)).toEqual(whole)
  }
})

it('keeps nothing that is not read', () => {
  const kept = keptProduct(JSON.stringify({
    status: 'success', creator: 'someone',
    product: { code: '1', product_name: 'A', editors_tags: ['someone'], nutriments: { 'energy-kcal_100g': 1, salt_100g: 2 } },
  }))
  expect(JSON.parse(kept)).toEqual({ status: 'success', product: { code: '1', product_name: 'A', nutriments: { 'energy-kcal_100g': 1 } } })
})
