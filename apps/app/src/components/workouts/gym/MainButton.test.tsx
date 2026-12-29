import { render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
import { StyleSheet } from 'react-native'
import { useThemeStore } from '../../../lib/lyftr'
import { palettes } from '../../../theme/theme'
import { MainButton } from './MainButton'

describe('MainButton', () => {
  // One primary colour across the app: the workout's button is the one Welcome and Home have.
  it.each(['light', 'dark'] as const)('is the primary colour in the %s theme', async (mode) => {
    useThemeStore.setState({ mode })
    await render(<MainButton label="Log set" small={false} onPress={() => {}} />)
    expect(StyleSheet.flatten(screen.getByTestId('gym-main-button').props.style).backgroundColor).toBe(palettes[mode].cta)
  })
})
