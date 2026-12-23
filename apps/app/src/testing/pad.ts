import { fireEvent, screen } from '@testing-library/react-native'

/** Type on the app's own pad: a press on the number, then its keys. */
export async function typeOnPad(number: Parameters<typeof fireEvent.press>[0] | null, keys: string) {
  if (number) await fireEvent.press(number)
  for (const key of keys) await fireEvent.press(screen.getByRole('button', { name: key }))
}

/** What a drawn number reads. */
export const reads = (number: { props: { accessibilityValue?: { text?: string } } }) => number.props.accessibilityValue?.text
