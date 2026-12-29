// Web only (metro.config.js): the muscle diagram's wrapper without the outline. Every screen passes
// border="none", so the library's two outline paths (9 kB gzipped of the export) are never drawn.
const { createElement } = require('react')
const Svg = require('react-native-svg').default

exports.SvgMaleWrapper = function SvgMaleWrapper({ children, scale, side }) {
  return createElement(Svg, {
    viewBox: side === 'front' ? '0 0 724 1448' : '724 0 724 1448',
    height: 400 * scale,
    width: 200 * scale,
    accessibilityLabel: `male-body-${side}`,
  }, children)
}
