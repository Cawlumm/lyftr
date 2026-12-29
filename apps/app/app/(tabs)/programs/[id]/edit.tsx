import { Redirect, useLocalSearchParams } from 'expo-router'

// There is no edit page: everything is changed on the program itself. Old addresses lead there.
export default function EditProgram() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <Redirect href={`/programs/${id}`} />
}
