// What a fix over the air must have in common with the build it goes to, beside the native part:
// used by fingerprint.config.js (for every build and every fix) and by fix-guard.mjs (in CI).
/* global __dirname */
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const PHONE_DATABASE = 'packages/shared/src/phone/upgrades.ts'
const digest = (text) => crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex')

// The steps that shape the database on the phone. A fix with one more step could not be taken back:
// the older code refuses a newer database (PhoneDataError 'newer').
const phoneDatabase = () => digest(fs.readFileSync(path.join(__dirname, '../../..', PHONE_DATABASE), 'utf8'))

// The EXPO_PUBLIC_ values are written into the JavaScript. A fix made without them would turn off the
// phone way, the accounts or Pro on every phone it reaches. EXPO_PUBLIC_PROJECT_ROOT is Metro's own
// and names a folder of the computer.
const publicValues = (env = process.env) => digest(JSON.stringify(Object.keys(env)
  .filter((name) => name.startsWith('EXPO_PUBLIC_') && name !== 'EXPO_PUBLIC_PROJECT_ROOT' && env[name])
  .sort().map((name) => [name, env[name]])))

module.exports = { PHONE_DATABASE, digest, phoneDatabase, publicValues }
