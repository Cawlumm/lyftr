import { useLocalSearchParams } from 'expo-router'
import { ProgramPage } from '../../../src/components/program/ProgramPage'

export default function Program() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <ProgramPage key={id} id={Number(id)} />
}
