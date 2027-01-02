import { Redirect } from 'expo-router'
import { ProOnly } from '../src/components/pro/ProOnly'
import { fit } from '../src/shop/fit'

export default function FitRoute() {
  return fit ? <ProOnly useBegun={fit.useBegun}><fit.FitScreen /></ProOnly> : <Redirect href="/" />
}
