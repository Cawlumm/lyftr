// The fingerprint is the runtime version of a store build: a fix reaches only the builds with the same
// one (docs/guides/updates.md). By default it covers the native part. These two make it refuse what
// would do harm on a phone that has it.
const { phoneDatabase, publicValues } = require('./scripts/fix-parts')

/** @type {import('expo/fingerprint').Config} */
module.exports = {
  extraSources: [
    { type: 'contents', id: 'phoneDatabase', contents: phoneDatabase(), reasons: ['phoneDatabase'] },
    { type: 'contents', id: 'publicValues', contents: publicValues(), reasons: ['publicValues'] },
  ],
}
