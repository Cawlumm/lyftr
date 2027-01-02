// A small drawing of each thing, for the list of what he has.
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import type { Gear } from './rewards'

export function GearIcon({ gear, color, size = 28 }: { gear: Gear; color: string; size?: number }) {
  const line = { stroke: color, strokeWidth: 2.4, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28">
      {gear === 'headband' ? <><Path {...line} d="M3 11c7-4 15-4 22 0v6c-7-4-15-4-22 0z" /><Path {...line} d="M25 14l1 7M22 15l-1 7" /></> : null}
      {gear === 'belt' ? <><Rect {...line} x={2} y={10} width={24} height={9} rx={3} /><Rect {...line} x={10} y={8} width={8} height={13} rx={2} /></> : null}
      {gear === 'medal' ? <><Path {...line} d="M8 3l6 9 6-9" /><Circle {...line} cx={14} cy={18} r={7} /></> : null}
      {gear === 'bag' ? <><Rect {...line} x={3} y={10} width={22} height={13} rx={6} /><Path {...line} d="M10 10c0-7 8-7 8 0M14 10v13" /></> : null}
      {gear === 'patch' ? <><Rect {...line} x={4} y={5} width={20} height={18} rx={6} /><Path {...line} d="M10 14l3 3 5-6" /></> : null}
    </Svg>
  )
}
