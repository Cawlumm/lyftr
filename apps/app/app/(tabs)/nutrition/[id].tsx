import { Redirect, useLocalSearchParams } from 'expo-router'

// An entry is changed in a sheet over its day; a link to one opens that.
export default function FoodEntryRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <Redirect href={`/nutrition?entry=${id}`} />
}
