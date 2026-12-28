// Metro config. The monorepo wiring that used to live here is gone: since SDK 52
// expo/metro-config detects a monorepo and sets watchFolders and nodeModulesPaths
// itself, and the docs say to delete the manual versions rather than keep them in step
// ("Expo configures Metro automatically for monorepos ... If you previously had manual
// configuration, delete these properties"). Ours were the pre-52 recipe, and pointing
// watchFolders at the workspace root by hand is what made metro-file-map crawl the
// session worktrees under .claude and die with "Failed to start watch mode".
const { getDefaultConfig } = require('expo/metro-config')
const { withNativeWind } = require('nativewind/metro')
const path = require('path')

const projectRoot = __dirname
const workspaceRoot = path.resolve(projectRoot, '../..')

const config = getDefaultConfig(projectRoot)


// WEB-ONLY: force zustand to its CJS build, and this is load-bearing - measured, not
// assumed. Exporting the web bundle four ways:
//
//   override + babel plugin   0 occurrences of import.meta
//   override alone            0
//   babel plugin alone        2   <- zustand's ESM build, would throw at runtime
//   neither                   2
//
// babel-plugin-transform-import-meta was carried alongside this for the same problem and
// never solved it (Babel does not reach that dependency's output the way this does), so
// it has been removed. If you are tempted to delete the block below because Metro's
// package-exports resolution looks like it should pick CJS on its own, export the web
// bundle and grep for import.meta first - it does not.
//
// WEB-ONLY detail: force zustand to its CJS build. On web, Metro's package-exports resolution
// picks zustand's ESM (esm/*.mjs), which uses bare `import.meta` — Metro can't bundle
// that ("Cannot use 'import.meta' outside a module"). Native resolves the CJS build
// already, so this override is scoped to platform === 'web'.
const defaultResolveRequest = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // WEB-ONLY: the muscle diagram never passes `gender`, so the library's female figure is dead
  // weight in the export (about 20 kB gzipped against perf-budget.json). Pass it anywhere and
  // this has to go; bodyFigureWeb.test.ts holds that.
  if (platform === 'web' && /\/(bodyFemale(Front|Back)|SvgFemaleWrapper)$/.test(moduleName)
    && context.originModulePath.includes('react-native-body-highlighter')) {
    return { type: 'empty' }
  }
  // WEB-ONLY: and it draws no outline (bodyFigureWeb.test.ts holds that too).
  if (platform === 'web' && moduleName.endsWith('/SvgMaleWrapper') && context.originModulePath.includes('react-native-body-highlighter')) {
    return { type: 'sourceFile', filePath: path.resolve(projectRoot, 'src/lib/bodyWrapperWeb.js') }
  }
  // WEB-ONLY: reanimated's start-up check of the worklets version brings semver with it.
  if (platform === 'web' && moduleName === 'react-native-reanimated/scripts/validate-worklets-version') {
    return { type: 'sourceFile', filePath: path.resolve(projectRoot, 'src/lib/webWorkletsCheck.js') }
  }
  // WEB-ONLY: the buzz at the end of a rest is an iPhone's, so its offers and its setting stay out
  // of the export. EXPO_PUBLIC_REST_ALERT_PREVIEW keeps them, for looking at them in a browser.
  if (platform === 'web' && !process.env.EXPO_PUBLIC_REST_ALERT_PREVIEW && /\/(RestBuzzOffer|RestBuzzStep|RestAlertRow)$/.test(moduleName)) {
    return { type: 'sourceFile', filePath: path.resolve(projectRoot, 'src/lib/webNoRestAlert.js') }
  }
  if (platform === 'web' && (moduleName === 'zustand' || moduleName.startsWith('zustand/'))) {
    const sub = moduleName === 'zustand' ? 'index' : moduleName.slice('zustand/'.length)
    return {
      type: 'sourceFile',
      filePath: path.resolve(workspaceRoot, 'node_modules/zustand', `${sub}.js`),
    }
  }
  return (defaultResolveRequest ?? context.resolveRequest)(context, moduleName, platform)
}

module.exports = withNativeWind(config, { input: './global.css' })
