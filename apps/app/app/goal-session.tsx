import { Redirect } from 'expo-router'
import { ProOnly } from '../src/components/pro/ProOnly'
import { goals } from '../src/shop/goals'

export default function Route() {
  return goals ? <ProOnly useBegun={goals.useBegun}><goals.SessionScreen /></ProOnly> : <Redirect href="/" />
}
