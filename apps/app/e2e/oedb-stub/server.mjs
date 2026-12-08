// A stand-in for open-exercise-db's published catalog, so the e2e stack never reads the real one.
//
// oedb is a static catalog on GitHub Pages: a manifest, one content-addressed file per locale,
// and images. This serves the same files, built once at startup from catalog.json (a recorded
// subset, see record.mjs), so a boot sync from here touches nothing outside the stack. oedb's
// hosted API is retired; nothing here answers /api/v1/, and the CI guard fails a run whose
// backend asked for it.
//
// No dependencies: node:*-alpine runs it from a bind mount (apps/app/e2e/oedb-stub/compose.yml).
import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const PORT = Number(process.env.PORT || 8090)
// Image URLs are written absolute, against this origin, because the browser loads them and
// cannot resolve the compose service name the backend uses (the backend's thumbnail fetch
// falls back to its catalog base for that reason). Unset, they stay relative, as a mirror's may.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '')

const raw = readFileSync(new URL('./catalog.json', import.meta.url), 'utf8')
if (raw.includes('.run.app')) throw new Error('catalog.json names the hosted oedb; re-record it')
const catalog = JSON.parse(raw)

// Published images live beside the manifest, named by id, as on GitHub Pages.
const imageUrl = (id) => `${PUBLIC_URL}/v1/images/${id}.png`
const withImages = (e) => ({
  ...e,
  images: e.images.map((img) => ({
    ...img,
    url: imageUrl(img.id),
    content_type: 'image/png',
    variants: (img.variants ?? []).map((v) => ({ ...v, url: imageUrl(img.id), content_type: 'image/png' })),
  })),
})
const english = catalog.exercises.map(withImages)

// A locale the fixture has no row for is answered in English, field by field, as oedb does.
function localized(e, locale) {
  const t = catalog.translations[locale]?.[e.id]
  return t ? { ...e, translation: t } : e
}

// The snapshot: one file per locale in the catalog, named by a hash of its bytes, plus the
// manifest that lists them. Non-English files carry every exercise, answered in English where
// the fixture has no translation, exactly as oedb's own locale files do.
const snapshotFiles = new Map()
const snapshotLocales = []
for (const code of ['en', ...catalog.locales.filter((l) => l !== 'en')]) {
  const items = english.map((e) => (code === 'en' ? e : localized(e, code))).sort((a, b) => (a.id < b.id ? -1 : 1))
  const body = Buffer.from(JSON.stringify({ exercises: items, total: items.length }))
  const sha256 = createHash('sha256').update(body).digest('hex')
  const file = `exercises.${code}.${sha256.slice(0, 16)}.json`
  snapshotFiles.set(file, body)
  snapshotLocales.push({ code, file, total: items.length, sha256 })
}
const manifest = { schema_version: 1, generated_at: new Date().toISOString(), published_at: new Date().toISOString(), source: PUBLIC_URL || 'http://oedb-stub:8090', locales: snapshotLocales }

// A 1x1 transparent PNG: what the specs need from an image is that it loads.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

function send(req, res, status, body, maxAge = 300, type = Buffer.isBuffer(body) ? 'image/png' : 'application/json') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))
  const etag = `"${createHash('md5').update(buf).digest('hex')}"`
  res.setHeader('Cache-Control', `public, max-age=${maxAge}, stale-while-revalidate=86400`)
  res.setHeader('ETag', etag)
  if (status === 200 && req.headers['if-none-match'] === etag) {
    res.writeHead(304).end()
    return 304
  }
  res.writeHead(status, { 'Content-Type': type }).end(buf)
  return status
}

function route(req, res) {
  const url = new URL(req.url, 'http://stub')
  const path = url.pathname
  let m
  if (req.method !== 'GET') return send(req, res, 405, { detail: 'GET only' })
  if (path === '/health') return send(req, res, 200, { ok: true }, 0)
  if (path === '/v1/manifest.json') return send(req, res, 200, manifest, 0)
  m = path.match(/^\/v1\/(exercises\.[A-Za-z0-9-]+\.[0-9a-f]{16}\.json)$/)
  if (m && snapshotFiles.has(m[1])) return send(req, res, 200, snapshotFiles.get(m[1]), 31536000, 'application/json')
  if (/^\/v1\/images\/[0-9a-f-]{36}\.png$/.test(path)) return send(req, res, 200, PNG, 31536000)
  return send(req, res, 404, { detail: 'not found' })
}

createServer((req, res) => {
  const status = route(req, res)
  // The CI guard greps this log: a manifest line proves the backend synced from here.
  // The request line is the caller's text: drop line breaks so one request cannot forge another log line.
  if (req.url !== '/health') console.log(`${req.method} ${req.url} ${status}`.replace(/[\r\n]/g, ''))
}).listen(PORT, () => console.log(`oedb stub: ${english.length} exercises on :${PORT}`))
