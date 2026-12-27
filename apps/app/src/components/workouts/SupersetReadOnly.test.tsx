import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { Text, View } from 'react-native'
import { SupersetList } from './SupersetReadOnly'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const rows = [{ superset_group: 1 }, { superset_group: 1 }, { superset_group: null }, {}]

describe('SupersetReadOnly (en)', () => {
  it('renders a linked pair in one block with tags, a connector and one rest footer', async () => {
    const list = [
      { superset_group: 1, rest_seconds: 0, exercise: { name: 'Bench' }, sets: [{}, {}] },
      { superset_group: 1, rest_seconds: 75, exercise: { name: 'Row' }, sets: [{}, {}] },
      { superset_group: null, rest_seconds: 90, exercise: { name: 'Curl' }, sets: [{}] },
    ]
    await render(
      <SupersetList
        rows={list}
        restOn
        renderMember={(ex, slot) => (
          <View>
            <Text>{`${ex.exercise?.name}${slot.tag ? ` ${slot.tag}` : ''}`}</Text>
          </View>
        )}
      />,
    )
    expect(screen.getAllByLabelText(/^Superset A, 2 exercises/)).toHaveLength(1)
    expect(screen.getByText('Bench A1')).toBeTruthy()
    expect(screen.getByText('Row A2')).toBeTruthy()
    expect(screen.getByText('Curl')).toBeTruthy()
    expect(screen.getByLabelText(/Straight to Row/)).toBeTruthy()
    // The rest reads as a clock, as everywhere.
    expect(screen.getAllByLabelText(/Rest 1:15 after Row/)).toHaveLength(1)
  })
})
