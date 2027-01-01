// Spanish writes 182,5: the fields a set is typed into show it and read it back.
import { fireEvent, render, screen } from '@testing-library/react-native'
import { i18n } from '@lyftr/shared'
import { useSettingsStore } from '../../lib/lyftr'
import { SetFields } from '../workouts/SetFields'
import { NumberField } from './NumberField'
import { inMark } from './numberRule'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

beforeAll(async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: false })
  await i18n.changeLanguage('es')
})
afterAll(() => i18n.changeLanguage('en'))

it('leaves words in a field alone', () => {
  expect(['182.5', '.5', '+2.5', '12.', 'Add wt.'].map(inMark)).toEqual(['182,5', ',5', '+2,5', '12,', 'Add wt.'])
})

it('shows a comma in the gym plate field and reads one typed', async () => {
  const onChange = jest.fn()
  await render(<NumberField value="182.5" placeholder="92.5" onChange={onChange} accessibilityLabel="Peso" className="" style={{}} placeholderColor="#000" />)
  const field = screen.getByLabelText('Peso')
  expect(field.props.value).toBe('182,5')
  expect(field.props.placeholder).toBe('92,5')
  await fireEvent.changeText(field, '90,5')
  expect(onChange).toHaveBeenLastCalledWith('90.5')
  expect(screen.getByLabelText('Peso').props.value).toBe('90,5')
})

it('shows a comma in a set row and reads one typed', async () => {
  const onChange = jest.fn()
  await render(<SetFields look="plate" type="weight_reps" unit="lbs" value={{ weight: 182.5, reps: 8 }} placeholders={{ weight: '92.5' }} labels={{ weight: 'Peso', reps: 'Reps' }} onChange={onChange} />)
  const field = screen.getByLabelText('Peso')
  expect(field.props.value).toBe('182,5')
  expect(field.props.placeholder).toBe('92,5')
  await fireEvent.changeText(field, '90,5')
  expect(onChange).toHaveBeenLastCalledWith('weight', 90.5)
})
