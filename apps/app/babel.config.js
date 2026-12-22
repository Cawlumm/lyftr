module.exports = function (api) {
  // Metro names the platform it is building for; asking also keys the cache on the answer.
  const web = api.caller((caller) => caller?.platform === 'web')
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    plugins: [
      // Rewrite `import.meta` so the web target can bundle deps' ESM builds that use it
      // (e.g. zustand's dev warnings) — Metro can't handle bare import.meta. No-op on
      // native (which resolves those packages' CJS builds).
      // Reanimated 4 moved its Babel plugin into react-native-worklets. MUST be last.
      // On the web a worklet is the function itself, so the source copies the UI thread is given on a
      // phone are left out there: about 47 KB gzipped across the app.
      ['react-native-worklets/plugin', { omitNativeOnlyData: web }],
    ],
  }
}
