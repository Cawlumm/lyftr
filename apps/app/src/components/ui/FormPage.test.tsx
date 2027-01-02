import { useState } from 'react'
import { Text } from 'react-native'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

const mockRouter = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) }
let mockPrevent: { on: boolean; cb?: (o: { repeat: () => void }) => void } = { on: false }
const mockDisable = jest.fn()
jest.mock('expo-router', () => ({
  router: { back: () => mockRouter.back(), replace: (...a: unknown[]) => mockRouter.replace(...a), canGoBack: () => mockRouter.canGoBack() },
  usePreventRemove: (on: boolean, cb: (o: { repeat: () => void }) => void) => { mockPrevent = { on, cb }; return mockDisable },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
let mockBottom = 0
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: mockBottom, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

import { FormField, FormPage, useDiscardGuard } from './FormPage'
import { usePad } from './Pad'
import { NumberBox } from './NumberBox'
import { TabBarInsetContext } from '../shell/barLayout'

function Page(props: { secondary?: { label: string; onPress: () => void }; dirty?: boolean; error?: string | null; onRetry?: () => void; onPress?: () => void; destructive?: object }) {
  const guard = useDiscardGuard(!!props.dirty)
  return (
    <FormPage
      title="Edit thing" subtitle={<Text>Sub</Text>} guard={guard} secondary={props.secondary} error={props.error} onRetry={props.onRetry}
      primary={{ label: 'Save', onPress: props.onPress ?? jest.fn() }}
      destructive={props.destructive as never}
    >
      <Text>body</Text>
      <FormField accessibilityLabel="Thing" />
    </FormPage>
  )
}

beforeEach(() => { Object.values(mockRouter).forEach((f) => f.mockClear()); mockDisable.mockClear(); mockRouter.canGoBack.mockReturnValue(true) })

describe('FormPage', () => {
  it('keeps its buttons off the phone\'s own strip outside the tabs, and off the bar inside them', async () => {
    mockBottom = 24
    const inTabs = (inset: number) => <TabBarInsetContext.Provider value={inset}><Page /></TabBarInsetContext.Provider>
    const view = await render(inTabs(0))
    expect(screen.getByTestId('form-foot').props.style).toMatchObject({ marginBottom: 24 })
    await view.rerender(inTabs(90))
    expect(screen.getByTestId('form-foot').props.style).toMatchObject({ marginBottom: 90 })
    mockBottom = 0
  })

  it('shows the title, subtitle and body, and presses the primary action', async () => {
    const onPress = jest.fn()
    await render(<Page onPress={onPress} />)
    expect(screen.getByText('Edit thing')).toBeTruthy()
    expect(screen.getByText('Sub')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
    expect(onPress).toHaveBeenCalled()
  })

  it('does not wrap the content in a pressable or accessible element', async () => {
    await render(<Page />)
    let node = screen.getByText('body').parent
    while (node && node.type !== 'RCTScrollView' && String(node.type) !== 'ScrollView') {
      expect(node.props.onPress).toBeUndefined()
      expect(node.props.onClick).toBeUndefined()
      expect(node.props.accessible).not.toBe(true)
      node = node.parent
    }
  })

  it('says what went wrong next to the action', async () => {
    await render(<Page error="Couldn't save" />)
    expect(screen.getByText("Couldn't save")).toBeTruthy()
  })

  it('offers Try again beside the action when there is an error and a retry', async () => {
    const onRetry = jest.fn()
    await render(<Page error="Couldn't save" onRetry={onRetry} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('has no Try again without an error', async () => {
    await render(<Page onRetry={jest.fn()} />)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('shows a secondary action beside the primary', async () => {
    const onPress = jest.fn()
    await render(<Page secondary={{ label: 'Cancel', onPress }} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
    expect(onPress).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
  })

  describe('footer width', () => {
    const order = async (width: number) => {
      jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width, height: 800, scale: 2, fontScale: 1 })
      await render(<Page secondary={{ label: 'Cancel', onPress: jest.fn() }} />)
      const all = screen.getAllByRole('button')
      return { save: all.indexOf(screen.getByRole('button', { name: 'Save' })), cancel: all.indexOf(screen.getByRole('button', { name: 'Cancel' })) }
    }
    afterEach(() => jest.restoreAllMocks())
    it('stacks the primary above Cancel on a 320 screen', async () => {
      const o = await order(320)
      expect(o.save).toBeLessThan(o.cancel)
    })
    it('keeps Cancel beside the primary, before it, at 390', async () => {
      const o = await order(390)
      expect(o.cancel).toBeLessThan(o.save)
    })
    it('keeps the pair on one row at 360 and stacks at 359', async () => {
      const row = await order(360)
      expect(row.cancel).toBeLessThan(row.save)
      await screen.unmount()
      const stacked = await order(359)
      expect(stacked.save).toBeLessThan(stacked.cancel)
    })
    it('does the same for the retry button beside an error', async () => {
      const retryOrder = async (width: number) => {
        jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width, height: 800, scale: 2, fontScale: 1 })
        const r = await render(<Page error="Nope" onRetry={jest.fn()} />)
        const all = screen.getAllByRole('button')
        const o = { save: all.indexOf(screen.getByRole('button', { name: 'Save' })), retry: all.indexOf(screen.getByRole('button', { name: 'Try again' })) }
        await r.unmount()
        return o
      }
      const row = await retryOrder(360)
      expect(row.retry).toBeLessThan(row.save)
      const stacked = await retryOrder(359)
      expect(stacked.save).toBeLessThan(stacked.retry)
    })
  })

  it('Back goes back', async () => {
    await render(<Page />)
    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }))
    expect(mockRouter.back).toHaveBeenCalled()
  })

  it('guards leaving only while dirty, behind a Discard changes sheet that Keep editing closes', async () => {
    await render(<Page dirty />)
    expect(mockPrevent.on).toBe(true)
    const repeat = jest.fn()
    await waitFor(() => mockPrevent.cb?.({ repeat }))
    expect(await screen.findByText('Discard changes?')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Keep editing' }))
    expect(repeat).not.toHaveBeenCalled()
  })

  it('Discard lets the blocked navigation through', async () => {
    await render(<Page dirty />)
    const repeat = jest.fn()
    await waitFor(() => mockPrevent.cb?.({ repeat }))
    await fireEvent.press(await screen.findByRole('button', { name: 'Discard' }))
    expect(mockDisable).toHaveBeenCalled()
    expect(repeat).toHaveBeenCalled()
  })

  it('does not guard a clean page', async () => {
    await render(<Page />)
    expect(mockPrevent.on).toBe(false)
  })

  it('a destructive action confirms first, then runs', async () => {
    const onConfirm = jest.fn().mockResolvedValue(undefined)
    await render(<Page destructive={{ label: 'Delete', confirmTitle: 'Delete it?', confirmMessage: 'Gone.', confirmLabel: 'Yes, delete', onConfirm, failedMessage: 'Failed' }} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).not.toHaveBeenCalled()
    await fireEvent.press(await screen.findByRole('button', { name: 'Yes, delete' }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
  })

  it('a destructive action that fails says so in the sheet and stays open', async () => {
    const onConfirm = jest.fn().mockRejectedValue(new Error('boom'))
    await render(<Page destructive={{ label: 'Delete', confirmTitle: 'Delete it?', confirmMessage: 'Gone.', confirmLabel: 'Yes, delete', onConfirm, failedMessage: 'Could not delete' }} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }))
    await fireEvent.press(await screen.findByRole('button', { name: 'Yes, delete' }))
    expect(await screen.findByText(/Could not delete|reach the server/)).toBeTruthy()
    expect(screen.getByText('Delete it?')).toBeTruthy()
  })
})

it('draws no footer line under the keys, and takes no height from the form for them', async () => {
  function Keys() {
    const pad = usePad(['n'])
    const [value, setValue] = useState('5')
    return (
      <FormPage pad={pad} title="T" primary={{ label: 'Save', onPress: jest.fn() }}>
        <NumberBox pad={pad} id="n" name="n" label="Number" value={value} onChange={setValue} />
      </FormPage>
    )
  }
  await render(<Keys />)
  const foot = () => screen.getByTestId('form-foot').props.className as string
  expect(foot()).toContain('border-surface-border')
  await fireEvent.press(screen.getByLabelText(/^Number/))
  expect(screen.getByTestId('number-pad')).toBeTruthy()
  expect(foot()).toContain('border-transparent')
})
