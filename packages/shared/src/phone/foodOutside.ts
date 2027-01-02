// The outside food database: the addresses asked and its answers turned into foods
// (backend/controllers/food.go). Pure; foodFetch.ts does the asking. The answers both must give are
// in cases/foodOutside.json: change a rule there first.

import './marker'
import type { FoodSearchResult } from '../types'
import { trimSpace } from './goText'
import { isBarcode } from '../utils/food'
import type { Refusal } from './limits'

/** Who the server says it is, with the app's version: no person and no device in it. */
export const userAgent = (version: string): string =>
  `Lyftr/${version} (https://github.com/Cawlumm/lyftr; nutrition-tracker)`

/** The language subtag of the app's locale: pt for pt-BR, as the server cuts it. */
export const baseLanguage = (locale: string): string => {
  const base = locale.split('-')[0].trim().toLowerCase()
  return /^[a-z]{2,8}$/.test(base) ? base : 'en'
}

// url.QueryEscape: encodeURIComponent leaves !'()* and writes a space as %20. It throws on half a
// character (a cut emoji), which is sent as the sign for a broken one.
const queryEscape = (s: string): string =>
  encodeURIComponent([...s].map((c) => (/^[\ud800-\udfff]$/.test(c) ? '\ufffd' : c)).join('')).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace(/%20/g, '+')

export const searchUrl = (q: string, locale: string, limit = 20): string => {
  const lang = baseLanguage(locale)
  const size = limit > 0 && limit <= 50 ? limit : 20
  const langs = lang === 'en' ? lang : `${lang},en`
  const names = `product_name,product_name_en${lang === 'en' ? '' : `,product_name_${lang}`}`
  return `https://search.openfoodfacts.org/search?q=${queryEscape(q)}&langs=${langs}&page_size=${size}&page=1&fields=code,${names},brands,nutriments,serving_size,image_url`
}

/** English and Spanish names always come; another language is asked for by name. */
export const productUrl = (code: string, locale: string): string => {
  const lang = baseLanguage(locale)
  const names = `product_name,product_name_en,product_name_es${lang === 'en' || lang === 'es' ? '' : `,product_name_${lang}`}`
  return `https://world.openfoodfacts.org/api/v3/product/${code}.json?fields=code,${names},brands,nutriments,serving_size,serving_quantity,product_quantity_unit,image_url`
}

export const searchRefusal = (q: string): Refusal | null => (q ? null : { status: 400, code: 'SEARCH_TERM_REQUIRED' })

export const barcodeRefusal = (code: string): Refusal | null =>
  isBarcode(code) ? null : { status: 400, code: 'INVALID_BARCODE' }

type Json = Record<string, unknown>

// An answer the server cannot read is its INTERNAL_ERROR, the whole answer and not the one field.
class Unreadable extends Error {}
const unreadable = (): never => { throw new Unreadable() }

// The server's decoder: nothing sent and null are the empty value, another type breaks the answer.
const object = (v: unknown): Json =>
  v == null ? {} : typeof v === 'object' && !Array.isArray(v) ? (v as Json) : unreadable()
const text = (v: unknown): string => (v == null ? '' : typeof v === 'string' ? v : unreadable())
const num = (v: unknown): number => (v == null ? 0 : typeof v === 'number' ? v : unreadable())
const list = (v: unknown): unknown[] => (v == null ? [] : Array.isArray(v) ? v : unreadable())

// A figure or a quantity comes as a number or as text; text that is no number is none.
const quantity = (v: unknown): number => {
  if (typeof v !== 'string') return num(v)
  const s = trimSpace(v)
  return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(s) && Number.isFinite(Number(s)) ? Number(s) : 0
}

// One text or a list of them. A language prefix ("xx:quaker") is not part of the brand.
const brandsOf = (v: unknown): string =>
  (typeof v === 'string' ? [v] : list(v).map(text))
    .flatMap((entry) => entry.split(','))
    .map((b) => trimSpace(b).replace(/^[a-z]{2,3}:([^\t\n\f\r ])/, '$1'))
    .filter(Boolean)
    .join(', ')

// A serving spelled in a volume means the figures are per 100 ml. With no label, the pack's unit.
const unitOf = (label: string, packUnit: string): 'g' | 'ml' =>
  /(^|[^a-z])(ml|cl|dl|l|litres?|liters?)([^a-z]|$)/i.test(label)
    || (!trimSpace(label) && trimSpace(packUnit).toLowerCase() === 'ml') ? 'ml' : 'g'

// The user's language, then English, then the name in whatever language the pack was entered in.
const nameOf = (p: Json, lang: string): string => {
  const inLanguage = (lc: string) => (typeof p[`product_name_${lc}`] === 'string' ? (p[`product_name_${lc}`] as string) : '')
  return [inLanguage(lang), inLanguage('en'), text(p.product_name)].map(trimSpace).find(Boolean) ?? ''
}

// Pure fat has about 900 kcal in 100 g and nothing has more; the rest is room for
// labels that round a small serving up: 130 a tablespoon of 14 g is 928.
const MOST_KCAL = 950

function productToFood(raw: unknown, locale: string): { food: FoodSearchResult; impossible: boolean } {
  const lang = baseLanguage(locale)
  const p = object(raw)
  const nutriments = object(p.nutriments)
  // All are read, so one of the wrong kind breaks the answer whichever set is shown.
  const figures = (per: string) => {
    const of = (name: string) => quantity(nutriments[`${name}_${per}`])
    const kcal = of('energy-kcal')
    const inKj = of('energy-kj')
    const energy = of('energy') // always kJ
    // Many products carry only kilojoules, which would read as 0 kcal.
    const kj = inKj || energy
    const calories = kcal !== 0 || kj <= 0 ? kcal : Math.round((kj / 4.184) * 10) / 10
    return [calories, of('proteins'), of('carbohydrates'), of('fat'), of('fiber')]
  }
  const said = { per100: figures('100g'), perServing: figures('serving') }
  // Figures that cannot be are no figures, whichever of them is the wrong one.
  const impossible = said.per100[0] > MOST_KCAL
  const none = [0, 0, 0, 0, 0]
  const { per100, perServing } = impossible ? { per100: none, perServing: none } : said
  const label = text(p.serving_size)
  const unit = unitOf(label, text(p.product_quantity_unit))
  const serving = perServing[0] > 0 && !!trimSpace(label)
  const [calories, protein, carbs, fat, fiber] = serving ? perServing : per100
  const amount = quantity(p.serving_quantity)
  const size = serving ? amount : 100
  const brand = brandsOf(p.brands)
  const image = text(p.image_url)
  const code = text(p.code)
  // Nobody entered any figure: not the same as a food that has none, which says 0.
  const noNumbers = impossible || !Object.keys(nutriments).some((k) => /^(energy|proteins|carbohydrates|fat)/.test(k))
  const food: FoodSearchResult = {
    name: nameOf(p, lang),
    ...(brand ? { brand } : {}),
    calories, protein, carbs, fat, fiber,
    serving_size: serving ? label : `100 ${unit}`,
    ...(size ? { serving_quantity: size } : {}),
    serving_unit: unit,
    ...(code ? { barcode: code } : {}),
    ...(image.startsWith('https://') ? { image_url: image } : {}),
    source: 'off',
    ...(noNumbers ? { no_numbers: true } : {}),
  }
  return { food, impossible }
}

const refusal = (status: number, code: string): Refusal => ({ status, code })
const INTERNAL = refusal(500, 'INTERNAL_ERROR')
const RATE_LIMITED = refusal(429, 'RATE_LIMITED')

function read<T>(body: string, of: (answer: Json) => T): T | Refusal {
  try {
    return of(object(JSON.parse(body)))
  } catch (err) {
    if (err instanceof Unreadable || err instanceof SyntaxError) return INTERNAL
    throw err
  }
}

/** GET food/search, from the database's status and answer. Products without a name are left out,
 *  and those with more energy than there can be. */
export function searchAnswer(status: number, body: string, lang: string): FoodSearchResult[] | Refusal {
  if (status === 429) return RATE_LIMITED
  if (status !== 200) return refusal(503, 'FOOD_SEARCH_UNAVAILABLE')
  return read(body, (answer) => {
    const hits = list(answer.hits)
    const products = list(answer.products)
    return (hits.length ? hits : products).map((p) => productToFood(p, lang))
      .filter((p) => p.food.name && !p.impossible).map((p) => p.food)
  })
}

/** GET food/barcode/:code, from the database's status and answer. */
export function productAnswer(status: number, body: string, lang: string): FoodSearchResult | Refusal {
  if (status === 429) return RATE_LIMITED
  if (status >= 500) return refusal(503, 'BARCODE_LOOKUP_UNAVAILABLE')
  return read(body, (answer): FoodSearchResult | Refusal => {
    const { food } = productToFood(answer.product, lang)
    return text(answer.status).startsWith('success') && food.name ? food : refusal(404, 'PRODUCT_NOT_FOUND')
  })
}

/**
 * The part of a product's answer that productAnswer reads, small enough to keep, and in every
 * language it came in. Only for a body productAnswer found a product in.
 */
export function keptProduct(body: string): string {
  const answer = object(JSON.parse(body))
  const product = object(answer.product)
  const read = ['code', 'brands', 'serving_size', 'serving_quantity', 'product_quantity_unit', 'image_url']
  const nutriments = Object.entries(object(product.nutriments))
    .filter(([k]) => /^(energy|proteins|carbohydrates|fat|fiber)/.test(k))
  return JSON.stringify({
    status: answer.status,
    product: {
      ...Object.fromEntries(Object.entries(product).filter(([k]) => read.includes(k) || k.startsWith('product_name'))),
      nutriments: Object.fromEntries(nutriments),
    },
  })
}
