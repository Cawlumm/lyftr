import { Ellipse, G, Rect } from 'react-native-svg'
import { ObjectFrame, SHADOW, useArt, type Family, type ObjectProps } from './art'

// One head each side (x 10 and 66, 20 wide) with a collar against the handle. The rim light sits
// on the left edge of both heads (light from the top left).
function Bell({ size, heavy }: ObjectProps & { heavy?: boolean }) {
  const head: Family = heavy ? 'navy' : 'peach'
  const stripe: Family | undefined = heavy ? 'sky' : undefined
  const h = heavy ? 54 : 44
  const { fill, defs } = useArt(stripe ? ['steel', head, stripe] : ['steel', head])
  const y = 48 - h / 2
  return (
    <ObjectFrame size={size}>
      {defs}
      <Ellipse cx="48" cy="87" rx="28" ry="4" fill={SHADOW} opacity={0.16} />
      <G transform="rotate(-18 48 48)">
        <Rect x="28" y="43" width="40" height="10" rx="5" fill={fill('steel')} />
        <Rect x="10" y={y} width="20" height={h} rx="7" fill={fill(head)} />
        <Rect x="66" y={y} width="20" height={h} rx="7" fill={fill(head)} />
        <Rect x="27" y="38" width="5" height="20" rx="2.5" fill={fill('steel')} />
        <Rect x="64" y="38" width="5" height="20" rx="2.5" fill={fill('steel')} />
        {stripe ? (
          <>
            <Rect x="17" y="38" width="4" height="20" rx="2" fill={fill(stripe)} />
            <Rect x="73" y="38" width="4" height="20" rx="2" fill={fill(stripe)} />
          </>
        ) : null}
        <Rect x="13" y={y + 5} width="3" height={h - 16} rx="1.5" fill="#fff" opacity={0.5} />
        <Rect x="69" y={y + 5} width="3" height={h - 16} rx="1.5" fill="#fff" opacity={0.5} />
      </G>
    </ObjectFrame>
  )
}
export const Dumbbell = ({ size }: ObjectProps) => <Bell size={size} />
// The same dumbbell in navy with a sky stripe, a taller head: the heavier look for the strength goal.
export const DumbbellHeavy = ({ size }: ObjectProps) => <Bell size={size} heavy />
