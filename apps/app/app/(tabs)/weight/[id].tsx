import { Redirect, useLocalSearchParams } from 'expo-router'

// A weigh-in opens as a sheet over the list, so a link to one does too.
export default function WeighInRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <Redirect href={`/weight?entry=${id}`} />
}
