// What the free limits have left for who is signed in, and what was used of them: suggestions taken and
// packets found. Counted on this phone, for the account.
import { useEffect } from 'react'
import { router, type Href } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { free, todayStr, type Free } from '@lyftr/shared'
import { shopAccount, useAccess, useSentLimits, useShop } from '.'
import { useWarmPro } from './warmPro'

/** What the person tapped to come to the Pro page: that part of it comes first. */
export type ProFrom = 'limit' | 'exercises' | 'scans' | 'chart' | 'muscles' | 'weights' | 'week'
export const proHref = (from: ProFrom) => `/pro?from=${from}` as const
export const openPro = (from: ProFrom): void => { router.push(proHref(from) as Href) }

interface Uses {
  suggestions: number
  /** The exercise page has said that they are used up. */
  told: boolean
  scans: number
  /** The day `scans` were counted on, by the person's own calendar. */
  day: string
  /** The packets found that day: the same one again is the same scan. */
  codes: string[]
}
const NONE: Uses = { suggestions: 0, told: false, scans: 0, day: '', codes: [] }

export const useUses = create<{ account: string | null; uses: Uses | null }>(() => ({ account: null, uses: null }))

const keyOf = (account: string) => `lyftr_free:${account}`
let reading: { account: string; done: Promise<void> } | null = null

function load(account: string): Promise<void> {
  if (reading?.account !== account || useUses.getState().account !== account) {
    useUses.setState({ account, uses: null })
    reading = {
      account,
      done: AsyncStorage.getItem(keyOf(account)).then((raw) => ({ ...NONE, ...(raw ? JSON.parse(raw) as Partial<Uses> : null) }), () => NONE)
        // What cannot be read counts as nothing used.
        .catch(() => NONE)
        .then((uses) => { if (useUses.getState().account === account) useUses.setState({ uses }) }),
    }
  }
  return reading.done
}

async function add(change: (uses: Uses) => Partial<Uses>): Promise<void> {
  const account = shopAccount()
  // With Pro nothing is counted: somebody whose Pro ends begins with all of them.
  if (!account || useShop.getState().kept?.status === 'on') return
  await load(account)
  const { account: now, uses } = useUses.getState()
  if (now !== account || !uses) return
  const next = { ...uses, ...change(uses) }
  useUses.setState({ uses: next })
  await AsyncStorage.setItem(keyOf(account), JSON.stringify(next)).catch(() => {})
}

const scansOn = (uses: Uses, day: string) => (uses.day === day ? uses.scans : 0)
const codesOn = (uses: Uses, day: string) => (uses.day === day ? uses.codes : [])

function useMine(): Uses | null {
  const account = shopAccount()
  const held = useUses()
  useEffect(() => { if (account) void load(account) }, [account])
  return held.account === account ? held.uses : null
}

/** The free limits for who is signed in, as the service sent them. */
export function useFree(): Free {
  const access = useAccess()
  return free(access, useSentLimits())
}

/** Suggestions still free to take; null is no limit. */
export function useSuggestionsLeft(): number | null {
  return useFree().left('suggestions', useMine()?.suggestions ?? null)
}

/** Packets still free to look up today; null is no limit. */
export function useScansLeft(): number | null {
  const uses = useMine()
  const left = useFree().left('scans_a_day', uses ? scansOn(uses, todayStr()) : null)
  useWarmPro(left === 0)
  return left
}

/** So many exercises got the weight that was suggested. */
export const noteSuggestions = (count: number): void => { void add((uses) => ({ suggestions: uses.suggestions + count })) }
/** A packet was found by its barcode. */
export const noteScan = (code: string): void => {
  void add((uses) => {
    const day = todayStr()
    const codes = codesOn(uses, day)
    return codes.includes(code) ? {} : { day, scans: scansOn(uses, day) + 1, codes: [...codes, code] }
  })
}
/** Whether this packet was found today already: looking at it again is free. */
export const scannedToday = (code: string): boolean => {
  const { account, uses } = useUses.getState()
  return !!uses && account === shopAccount() && codesOn(uses, todayStr()).includes(code)
}
export const noteTold = (): void => { void add(() => ({ told: true })) }
/** Whether the exercise page has said that the suggestions are used up; null while it is read. */
export const useTold = (): boolean | null => useMine()?.told ?? null
