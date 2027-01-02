import { render, screen } from '@testing-library/react-native'

jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: false }) }))
jest.mock('expo-router', () => ({ useIsFocused: () => true }))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

import { MASCOT_GEAR } from '../mascot/gear.generated'
import { StackFigure } from './StackFigure'

const BOX = { width: 300, height: 240, cx: 135, most: 90 }
const gear = () => screen.queryAllByTestId(/^mascot-gear-\d+$/, { includeHiddenElements: true }).map((p) => p.props.source)

it('he has his gear on from before the plate lands, and keeps it as he turns', async () => {
  const view = await render(<StackFigure id="t" plates={3} box={BOX} pose="mascotBuddy" gear={['belt']} drop still={false} label="3" />)
  expect(gear()).toEqual([MASCOT_GEAR.poses.lookup.belt, MASCOT_GEAR.poses.buddy.belt])
  await view.rerender(<StackFigure id="t" plates={3} box={BOX} pose="mascotBuddy" drop still={false} label="3" />)
  expect(gear()).toEqual([])
})
