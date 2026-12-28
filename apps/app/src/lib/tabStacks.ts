// Rule: a link into another tab opens its target as that tab's whole stack, so Back returns
// to the tab the link came from; a plain switch or a re-tap never leaves a tab on a stack such a
// link left behind. A tab mid-task (root plus more screens) keeps its stack, and so does a stack a
// cold deep link opened (a URL or refresh on /workouts/new is the user's own place in that tab).
// The link's stack is tagged so it can be told apart from a deep link's, which also lacks its root.
// Wired as UNSTABLE_router + screenListeners on <Tabs> in app/(tabs)/_layout.tsx.
import type { NavigationAction, Router, TabNavigationState } from 'expo-router'

type ParamListBase = Record<string, object | undefined>
type TabsState = TabNavigationState<ParamListBase>
type TabRoute = TabsState['routes'][number]
type NestedState = NonNullable<TabRoute['state']> & { routes: { name: string }[]; index?: number; [LINKED]?: true }
type HistoryItem = { type: 'route'; key: string }
type Result = ReturnType<Router<TabsState, NavigationAction>['getStateForAction']>
type Handled = { state: TabsState; affectedRouteKey: string | undefined }

const ROOT = 'index'
// Kept on the nested stack state: the stack routers spread state, and browser history restores whole snapshots.
const LINKED = 'lyftrOpenedByLink'
const RESET_TAB = 'LYFTR_RESET_TAB_TO_ROOT'
const LINK_TAB = 'LYFTR_MARK_TAB_LINKED'
const SHOW_PART = 'LYFTR_SHOW_PART'
const SWITCHING = new Set(['NAVIGATE', 'PUSH', 'JUMP_TO', 'REPLACE'])

export const resetTabToRoot = (name: string) => ({ type: RESET_TAB, payload: { name } }) as const

/** Switches to a part of a tab (Plan, History, Exercises): a folder's root, or one screen above it. A
 *  stack that holds only such pages is put on the one asked for; one with anything else open is a task
 *  under way and is kept as it is. */
export const showPart = (name: string, screen?: string) => ({ type: SHOW_PART, payload: { name, screen } }) as const
// The screens above a folder's root that are parts of a tab, not tasks in it.
const PART_SCREENS = new Set([ROOT, 'exercises'])

// A tab stack the root layout's redirect opened: the first workout started from onboarding, or the empty plan it made. The
// redirect mounts the tabs on it, which looks like a cold deep link, but nobody typed an address: it
// is a link into the tab and follows the same rule. The layout says so here, and the screen it opens
// marks its tab once that is mounted.
let redirected = false
export const expectRedirectedStack = (on: boolean) => { redirected = on }
export function markRedirectedStack(tabs: { dispatch(action: ReturnType<typeof markTabLinked>): void } | undefined, name: string): void {
  if (!redirected) return
  redirected = false
  tabs?.dispatch(markTabLinked(name))
}
export const markTabLinked = (name: string) => ({ type: LINK_TAB, payload: { name } }) as const

const nested = (route: TabRoute | undefined) => route?.state as NestedState | undefined
// A stack a cross-tab link left: tagged by the link, and still without the tab's root under it.
const isLinkLeftover = (route: TabRoute | undefined) => {
  const s = nested(route)
  return !!s && s[LINKED] === true && s.routes[0]?.name !== ROOT
}
const isAtRest = (route: TabRoute | undefined) => {
  const s = nested(route)
  return !s || s.routes.length <= 1 || isLinkLeftover(route)
}
const isHandled = (r: Result | undefined): r is Handled => !!r && typeof r === 'object' && 'state' in r

function clearTabs(state: TabsState, shouldClear: (route: TabRoute) => boolean): TabsState {
  if (!state.routes.some((r) => r.state && shouldClear(r))) return state
  return {
    ...state,
    routes: state.routes.map((r) => {
      if (!r.state || !shouldClear(r)) return r
      // params carry the link's `screen`/`params`, which a remounted stack would reopen.
      const { state: _state, params: _params, ...rest } = r
      return rest
    }),
  }
}

function asLinkedStack(resolved: NestedState & { routes: object[] }) {
  if (resolved.routes.length <= 1) return { ...resolved, [LINKED]: true as const }
  const focused = resolved.routes[resolved.index ?? resolved.routes.length - 1]
  return { ...resolved, routes: [focused], index: 0, [LINKED]: true as const }
}

function withOriginBeforeTarget(before: TabsState, after: TabsState): TabsState {
  const origin = before.routes[before.index]?.key
  const history = (after.history ?? []) as HistoryItem[]
  const target = history[history.length - 1]
  if (!origin || !target || target.key === origin || history[history.length - 2]?.key === origin) return after
  const earlier = history.slice(0, -1).filter((item) => item.key !== origin)
  return { ...after, history: [...earlier, { type: 'route' as const, key: origin }, target] }
}

export function tabRouterOverride(original: Router<TabsState, NavigationAction>) {
  return {
    getStateForAction(state: TabsState, action: NavigationAction, options: Parameters<typeof original.getStateForAction>[2]): Result {
      if (action.type === RESET_TAB) {
        const name = (action.payload as { name: string }).name
        const next = clearTabs(state, (r) => r.name === name)
        return { state: next, affectedRouteKey: next.routes[next.index]?.key }
      }
      if (action.type === SHOW_PART) {
        const { name, screen } = action.payload as { name: string; screen?: string }
        const target = nested(state.routes.find((r) => r.name === name))
        const onlyParts = !target || target.routes.every((r) => PART_SCREENS.has(r.name)) || isLinkLeftover(state.routes.find((r) => r.name === name))
        const switched = original.getStateForAction(state, { type: 'JUMP_TO', payload: { name } } as NavigationAction, options)
        if (!isHandled(switched) || !onlyParts) return switched
        const parts = screen ? [ROOT, screen] : [ROOT]
        const at = switched.state.routes.findIndex((r) => r.name === name)
        const shown = switched.state.routes[at]
        // Already there: the mounted pages stay mounted.
        const now = nested(shown)?.routes.map((r) => r.name)
        if (now && now.join() === parts.join()) return switched
        // A partial state, which the folder's own stack fills in. The pages it shares with what is
        // open keep their keys, so a part switched back to is as it was left.
        const open = (nested(shown)?.routes ?? []) as { name: string }[]
        const routes = parts.map((part) => open.find((r) => r.name === part) ?? { name: part })
        const { params: _params, ...route } = shown
        // The tab router only records a change of tab. A part above this folder's root is a visit of
        // its own on the web too, so the browser's Back leaves it as the phone's does.
        const deeper = state.routes[state.index]?.name === name && routes.length > (now?.length ?? 1)
        return {
          ...switched,
          ...(deeper && { browserHistory: { type: 'push' as const } }),
          state: {
            ...switched.state,
            routes: switched.state.routes.map((r, i) => (i === at ? { ...route, state: { stale: true, routes, index: routes.length - 1 } } : r)) as TabRoute[],
          },
        }
      }
      if (action.type === LINK_TAB) {
        const name = (action.payload as { name: string }).name
        const routes = state.routes.map((r) => (r.name === name && r.state ? { ...r, state: { ...r.state, [LINKED]: true } } : r)) as TabRoute[]
        return { state: { ...state, routes }, affectedRouteKey: state.routes[state.index]?.key }
      }
      const payload = action.payload as { name?: string; state?: NestedState & { routes: object[] } } | undefined
      const targetName = payload?.name
      const focused = state.routes[state.index]
      const switching =
        SWITCHING.has(action.type) &&
        (!action.target || action.target === state.key) &&
        payload !== undefined &&
        targetName !== undefined &&
        focused?.name !== targetName
      if (!switching) return original.getStateForAction(state, action, options)

      const target = state.routes.find((r) => r.name === targetName)
      let nextState = state
      let nextAction = action
      if (payload.state) {
        if (isAtRest(target)) {
          nextState = clearTabs(state, (r) => r.name === targetName)
          nextAction = { ...action, payload: { ...payload, state: asLinkedStack(payload.state) } }
        }
      } else if (isLinkLeftover(target)) {
        nextState = clearTabs(state, (r) => r.name === targetName)
      }

      const result = original.getStateForAction(nextState, nextAction, options)
      // Only a link puts its origin in the history; a tab-bar switch keeps the platform's backBehavior.
      if (!isHandled(result) || !payload.state || action.type === 'REPLACE') return result
      return { ...result, state: withOriginBeforeTarget(state, result.state) }
    },
  }
}

type PressProps = {
  navigation: { getState(): unknown; dispatch(action: ReturnType<typeof resetTabToRoot>): void }
  route: { name: string; key: string }
}

export const tabPressListener = ({ navigation, route }: PressProps) => ({
  tabPress: (e: { preventDefault(): void }) => {
    const tabs = navigation.getState() as TabsState
    if (tabs.routes[tabs.index]?.key !== route.key) return
    if (!isLinkLeftover(tabs.routes.find((r) => r.key === route.key))) return
    e.preventDefault()
    navigation.dispatch(resetTabToRoot(route.name))
  },
})
