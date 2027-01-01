import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const { setBackupRules, writeRules } = require('../../plugins/withPhoneBackup')

const manifest = () => ({ manifest: { application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'false' } }] } })

it('the manifest names our rules and allows backup', () => {
  expect(setBackupRules(manifest()).manifest.application[0].$).toMatchObject({
    'android:allowBackup': 'true',
    'android:fullBackupContent': '@xml/lyftr_backup_rules',
    'android:dataExtractionRules': '@xml/lyftr_data_extraction_rules',
  })
})

it('both rule files take the database, and leave the sign-in tokens out', () => {
  const root = mkdtempSync(join(tmpdir(), 'backup-rules-'))
  try {
    writeRules(root)
    const read = (name: string) => readFileSync(join(root, 'app/src/main/res/xml', name), 'utf8')
    for (const [name, sections] of [['lyftr_backup_rules.xml', 1], ['lyftr_data_extraction_rules.xml', 2]] as const) {
      const xml = read(name)
      expect(xml.match(/<include domain="file" path="SQLite\/"\/>/g)).toHaveLength(sections)
      expect(xml.match(/<include domain="sharedpref" path="\."\/>/g)).toHaveLength(sections)
      expect(xml.match(/<exclude domain="sharedpref" path="SecureStore"\/>/g)).toHaveLength(sections)
      for (const suffix of ['', '-journal', '-wal', '-shm']) {
        expect(xml.split(`<exclude domain="file" path="SQLite/lyftr-before-upgrade.db${suffix}"/>`)).toHaveLength(sections + 1)
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('secure-store writes no rules of its own over them', () => {
  const { expo } = require('../../app.json')
  expect(expo.plugins).toContainEqual(['expo-secure-store', expect.objectContaining({ configureAndroidBackup: false })])
  expect(expo.plugins).toContain('./plugins/withPhoneBackup')
})
