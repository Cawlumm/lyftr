import { useLocalSearchParams } from 'expo-router'
import { useRedirectedStack } from '../../../src/lib/useRedirectedStack'
import { ProgramPage } from '../../../src/components/program/ProgramPage'

export default function Program() {
  const { id } = useLocalSearchParams<{ id: string }>()
  // "I have my own plan" ends onboarding here.
  useRedirectedStack('programs')
  return <ProgramPage key={id} id={Number(id)} />
}
