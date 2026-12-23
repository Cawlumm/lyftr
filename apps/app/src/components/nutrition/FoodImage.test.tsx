import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { FoodPhoto } from './FoodImage'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

const SRC = 'https://images.openfoodfacts.org/x.jpg'
const images = () => screen.container.queryAll(n => n.type === 'Image')
const photo = () => images()[0]

// A photo OpenFoodFacts advertises but never delivers must not decide the layout, so
// "the src is set" is not what these assert on. Web's FoodImage.test.tsx pins the same.
describe('FoodPhoto', () => {
  it('shows nothing until the photo has loaded, in a box of its own size', async () => {
    await render(<FoodPhoto src={SRC} size={48} />)
    expect(photo().props.style).toMatchObject({ width: 48, height: 48, opacity: 0 })
    await fireEvent(photo(), 'load')
    expect(photo().props.style.opacity).toBe(1)
  })

  it('asks OpenFoodFacts for the 200px rendition in a row, and the 400 where it is large', async () => {
    const off = 'https://images.openfoodfacts.org/images/products/500/031/600/0256/front_en.21'
    const view = await render(<FoodPhoto src={`${off}.400.jpg`} size={48} />)
    expect(photo().props.source).toEqual({ uri: `${off}.200.jpg` })
    await view.rerender(<FoodPhoto src={`${off}.400.jpg`} size={104} large />)
    expect(photo().props.source).toEqual({ uri: `${off}.400.jpg` })
  })
})
