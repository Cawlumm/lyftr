import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { Toast } from './Toast'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

describe('Toast', () => {
  it('announces a tappable toast body as a button and calls onPress', async () => {
    const onPress = jest.fn()
    const onDismiss = jest.fn()
    await render(
      <Toast
        title="Workout discarded"
        description="Tap to view"
        onPress={onPress}
        onDismiss={onDismiss}
        autoDismissMs={0}
      />,
    )

    const toastButton = screen.getByRole('button', { name: /Workout discarded/ })
    await fireEvent.press(toastButton)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('does not give a non-tappable toast body a button role', async () => {
    const onDismiss = jest.fn()
    await render(
      <Toast
        title="Saved"
        onDismiss={onDismiss}
        autoDismissMs={0}
      />,
    )

    expect(screen.queryByRole('button', { name: /Saved/ })).toBeNull()
    expect(screen.getByText('Saved')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy()
  })
})
