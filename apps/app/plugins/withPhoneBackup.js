// Android's backup of the app: the phone's database goes with it, to the person's Google account and
// to a new phone. expo-secure-store writes rules that list shared preferences only, and Android then
// takes nothing else (https://developer.android.com/identity/data/autobackup), so its rules are
// switched off in app.json and these stand in their place. The sign-in tokens stay out, as before.
const fs = require('fs')
const path = require('path')
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins')

// The copy made before an upgrade (phone/expoDriver.ts) stays on the phone: with it a long history
// would be twice its size, and past 25 MB Android backs up nothing at all. A database put aside lies
// outside the folder.
const COPIES = ['', '-journal', '-wal', '-shm']
  .map((suffix) => `\n    <exclude domain="file" path="SQLite/lyftr-before-upgrade.db${suffix}"/>`)
  .join('')

// expo-sqlite keeps its databases in files/SQLite.
const RULES = `    <include domain="file" path="SQLite/"/>
    <include domain="sharedpref" path="."/>
    <exclude domain="sharedpref" path="SecureStore"/>${COPIES}`

const FILES = {
  // Android 11 and lower.
  'lyftr_backup_rules.xml': `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
${RULES}
</full-backup-content>
`,
  // Android 12 and higher.
  'lyftr_data_extraction_rules.xml': `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
${RULES}
  </cloud-backup>
  <device-transfer>
${RULES}
  </device-transfer>
</data-extraction-rules>
`,
}

function setBackupRules(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest)
  application.$['android:allowBackup'] = 'true'
  application.$['android:fullBackupContent'] = '@xml/lyftr_backup_rules'
  application.$['android:dataExtractionRules'] = '@xml/lyftr_data_extraction_rules'
  return manifest
}

/** `androidRoot` is the generated android folder. */
function writeRules(androidRoot) {
  const dir = path.join(androidRoot, 'app', 'src', 'main', 'res', 'xml')
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, xml] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, name), xml)
}

const withPhoneBackup = (config) => {
  config = withAndroidManifest(config, (mod) => {
    mod.modResults = setBackupRules(mod.modResults)
    return mod
  })
  return withDangerousMod(config, ['android', (mod) => {
    writeRules(mod.modRequest.platformProjectRoot)
    return mod
  }])
}

module.exports = withPhoneBackup
Object.assign(module.exports, { setBackupRules, writeRules })
