// The Pro page shown by itself: once for an account, after its first finished workout. Every other
// time it opens because somebody tapped something. Anything not known for sure is a no.
import { useEffect } from 'react'
import type { AfterFirstWorkoutStep } from '../../lib/afterFirstWorkout'
import { goalProSeen } from '../../lib/asked'
import { client, useAuthStore, useWorkoutSession } from '../../lib/lyftr'
import { phoneAccount } from '../../lib/phoneAccount'
import { markProShown, proShownDay } from '../../lib/proShown'
import { proForSale, shopAccount } from '../../shop'
import { warmProArt } from '../../shop/warmPro'
import { ProScreen } from './ProScreen'

/** Whether the workout just finished is the only one the account holds, by the account's own answer. */
async function onlyWorkout(): Promise<boolean> {
  // The phone's own count can be from before the account's workouts came: they are fetched first.
  // Without a network that fails, and there is nothing to sell either.
  if (useAuthStore.getState().place === 'phone' && !(await phoneAccount?.now())) return false
  const held = await client.workoutAPI.list({ limit: 2 })
  return Array.isArray(held) && held.length < 2
}

export async function proDue(): Promise<boolean> {
  const account = shopAccount()
  if (!account || goalProSeen()) return false
  if ((await proShownDay(account)) !== null) return false
  warmProArt()
  if (!(await proForSale()) || !(await onlyWorkout())) return false
  return shopAccount() === account && !goalProSeen() && useWorkoutSession.getState().session === null
}

function ProAfterFirst({ onDone }: { onDone: () => void }) {
  // Shown is shown, however it is left.
  useEffect(() => {
    const account = shopAccount()
    if (account) markProShown(account)
  }, [])
  return <ProScreen onDone={onDone} />
}

export const proAfterFirst: AfterFirstWorkoutStep = { key: 'pro', due: proDue, Page: ProAfterFirst }
