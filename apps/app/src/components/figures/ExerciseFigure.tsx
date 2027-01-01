import type { ComponentProps } from 'react'
import { View } from 'react-native'
import type * as Drawn from './kit'
import type { MovingProps, StillProps } from './kit'
import { useKit } from './useKit'

/** The still for a list. */
export function FigureStill(props: StillProps) {
  const { kit } = useKit()
  return kit ? <kit.FigureStill {...props} /> : null
}

/** The figure at full size, moving. Its room is held until it is there. */
export function MovingFigure(props: MovingProps) {
  const { kit } = useKit()
  return kit ? <kit.MovingFigure {...props} /> : <View style={{ width: '100%', height: props.height ?? '100%' }} />
}

/** Front and back of the body, the worked muscles in orange. */
export function BodyFigures(props: ComponentProps<typeof Drawn.BodyFigures>) {
  const { kit } = useKit()
  return kit ? <kit.BodyFigures {...props} /> : <View style={{ height: props.height }} />
}

/** One side of the body, its room held until it is there. */
export function BodySide(props: ComponentProps<typeof Drawn.BodySide>) {
  const { kit } = useKit()
  return kit ? <kit.BodySide {...props} /> : <View style={{ height: props.height }} />
}

/** The body close up around the main muscle, for a small box. */
export function BodyCloseUp(props: ComponentProps<typeof Drawn.BodyCloseUp>) {
  const { kit } = useKit()
  return kit ? <kit.BodyCloseUp {...props} /> : null
}
