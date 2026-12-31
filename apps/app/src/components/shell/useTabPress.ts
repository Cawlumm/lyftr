import { useRef } from 'react'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { navTabFor, type NavKey, type NavTab } from '../../lib/navTabs'
import { resetTabToRoot } from '../../lib/tabStacks'

// Screens with something unsaved on them: add and edit forms, and the running workout.
const TASK = /(^|\/)(new|edit|active)$/

// What a button of the bar or the sidebar does. A button can hold two folders, so it remembers which
// one was on screen: pressed from elsewhere it returns there, pressed while lit it goes to its tab's
// first page. The tabPress event is still emitted, so lib/tabStacks and each folder's stack act on it
// as they do with the default bar.
export function useTabPress({ state, emitter, navigateToTab, descriptors }: Pick<BottomTabBarProps, 'state' | 'emitter' | 'navigateToTab' | 'descriptors'>) {
  const focused = state.routes[state.index]?.name
  const lit = navTabFor(focused ?? '')?.key
  const last = useRef<Partial<Record<NavKey, string>>>({})
  if (lit) last.current[lit] = focused

  const press = (tab: NavTab) => {
    const on = lit === tab.key
    // A part hidden now (body weight, with "Show weight" off) is not one the button goes back to:
    // the tab opens on its first page instead.
    const kept = last.current[tab.key]
    const name = on ? tab.routes[0] : (kept && tab.routes.includes(kept) ? kept : tab.routes[0])
    const route = state.routes.find((r) => r.name === name)
    if (!route) return
    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
    if (event.defaultPrevented) return
    // Lit, but on the tab's other folder: back to the first page, whatever stack that was left on.
    if (on && focused !== name) {
      // A route's own stack sits on it at run time; the bar's types do not say so.
      const here = state.routes[state.index] as (typeof state.routes)[number] & { state?: { routes: { name: string }[] } }
      const { dispatch } = descriptors[route.key].navigation
      // The folder being left pops too, as on any re-tap, unless a form or a workout is open on it.
      if (!TASK.test(here.state?.routes.at(-1)?.name ?? '')) dispatch(resetTabToRoot(here.name))
      dispatch(resetTabToRoot(name))
    }
    if (focused !== name) navigateToTab(route.key)
  }

  return { lit, press }
}
