// Web only (metro.config.js): reanimated checks at start that the installed worklets fits it, and
// brings semver (5 kB gzipped of the export) to do it. The same versions are checked here once, by
// webWorkletsCheck.test.ts, so the export does not have to.
module.exports = () => ({ ok: true })
