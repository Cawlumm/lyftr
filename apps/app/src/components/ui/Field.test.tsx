import { Platform, StyleSheet } from 'react-native'
import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

// The style is chosen as the module loads, so the platform is set before it does.
it('on Android takes away the input\'s own padding, so the text stands in the middle', async () => {
  Platform.OS = 'android'
  const { Field } = require('./Field')
  await render(<Field accessibilityLabel="Name" />)
  expect(StyleSheet.flatten(screen.getByLabelText('Name').props.style)).toMatchObject({ paddingTop: 0, paddingBottom: 0, textAlignVertical: 'center' })
})
