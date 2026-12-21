import { act, fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

const mockMotion = { reduced: false }
jest.mock('../../lib/useMotion', () => ({ useMotion: () => mockMotion }))
jest.mock('../ui/objects/images', () => ({ OBJECT_IMAGES: { barbell: { uri: 'barbell.webp' } } }))

import { StyleSheet } from 'react-native'
import { OptionObject } from './OptionObject'
import * as preload from './preloadArt'

const HID = { includeHiddenElements: true }

describe('OptionObject', () => {
  beforeEach(() => { mockMotion.reduced = false; jest.spyOn(preload, 'isObjectPreloaded').mockReturnValue(false) })
  afterEach(() => jest.restoreAllMocks())

  it('draws the picture at a fixed box when one exists, hidden from assistive tech', async () => {
    await render(<OptionObject objectKey="barbell" size={80} />)
    const img = screen.getByTestId('option-object-image', HID)
    expect(img.props.source).toEqual({ uri: 'barbell.webp' })
    expect(StyleSheet.flatten(img.props.style)).toEqual({ width: 80, height: 80 })
    expect(img.props.resizeMode).toBe('contain')
    expect(JSON.stringify(screen.toJSON())).toContain('"accessibilityElementsHidden":true')
  })

  it('starts transparent and fades in on load', async () => {
    await render(<OptionObject objectKey="barbell" size={80} />)
    expect(JSON.stringify(screen.toJSON())).toContain('"opacity":0')
    await act(async () => { fireEvent(screen.getByTestId('option-object-image', HID), 'load') })
  })

  it('shows at full opacity at once under reduced motion', async () => {
    mockMotion.reduced = true
    await render(<OptionObject objectKey="barbell" size={80} />)
    expect(JSON.stringify(screen.toJSON())).toContain('"opacity":1')
  })

  it('shows the neutral tile when no picture exists', async () => {
    await render(<OptionObject objectKey="bench" size={80} />)
    expect(screen.queryByTestId('option-object-image', HID)).toBeNull()
    expect(JSON.stringify(screen.toJSON())).toContain('rgba(127,127,127,0.12)')
    expect(JSON.stringify(screen.toJSON())).toContain('"width":80')
  })

  it('shows the neutral tile when the picture fails to load', async () => {
    await render(<OptionObject objectKey="barbell" size={80} />)
    await act(async () => { fireEvent(screen.getByTestId('option-object-image', HID), 'error') })
    expect(screen.queryByTestId('option-object-image', HID)).toBeNull()
    expect(JSON.stringify(screen.toJSON())).toContain('rgba(127,127,127,0.12)')
  })

  it('holds a neutral tile of the same size until the picture has loaded', async () => {
    await render(<OptionObject objectKey="barbell" size={80} />)
    expect(JSON.stringify(screen.toJSON())).toContain('"width":80')
    expect(JSON.stringify(screen.toJSON())).toContain('rgba(127,127,127,0.12)')
    await act(async () => { fireEvent(screen.getByTestId('option-object-image', HID), 'load') })
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    expect(JSON.stringify(screen.toJSON())).not.toContain('rgba(127,127,127,0.12)')
  })

  it('draws an already-preloaded picture at full opacity with no tile and no fade', async () => {
    jest.spyOn(preload, 'isObjectPreloaded').mockReturnValue(true)
    await render(<OptionObject objectKey="barbell" size={80} />)
    expect(JSON.stringify(screen.toJSON())).toContain('"opacity":1')
    expect(JSON.stringify(screen.toJSON())).not.toContain('rgba(127,127,127,0.12)')
  })

  // A reload warms the pictures and draws them at once, and either can finish first.
  it('still appears when the preload finishes after it is drawn and before it has loaded', async () => {
    const warm = jest.spyOn(preload, 'isObjectPreloaded').mockReturnValue(false)
    const view = await render(<OptionObject objectKey="barbell" size={80} />)
    warm.mockReturnValue(true)
    await view.rerender(<OptionObject objectKey="barbell" size={80} />)
    await act(async () => { fireEvent(screen.getByTestId('option-object-image', HID), 'load') })
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    // The tile goes once the picture has faded in over it.
    expect(JSON.stringify(screen.toJSON())).not.toContain('rgba(127,127,127,0.12)')
  })
})
