import { StackRouter, TabRouter } from 'expo-router/build/react-navigation/routers/index'
import { expectRedirectedStack, markRedirectedStack, markTabLinked, resetTabToRoot, showPart, tabPressListener, tabRouterOverride } from './tabStacks'

const NAMES = ['index', 'workouts', 'programs', 'settings']
const OPTS = { routeNames: NAMES, routeParamList: {}, routeGetIdList: {} } as never

let seq = 0
const stack = (names: string[], index = names.length - 1) => ({
  key: `stack-${++seq}`,
  routeKeySeq: names.length,
  index,
  routeNames: ['index', 'x', 'y'],
  type: 'stack',
  stale: false,
  routes: names.map((name, i) => ({ key: `${name}-${seq}-${i}`, name })),
})
const marked = (s: ReturnType<typeof stack>) => ({ ...s, __internal__routerActionState: true })
// A stack a cross-tab link left behind carries the module's tag; a cold deep link's does not.
const linked = (s: ReturnType<typeof stack>) => ({ ...s, lyftrOpenedByLink: true }) as ReturnType<typeof stack>

type Nested = ReturnType<typeof stack>
function tabsState(focus: string, nestedByTab: Record<string, Nested | undefined> = {}, visited = [focus]) {
  const routes = visited.map((name) => ({ key: `${name}-tab`, name, ...(nestedByTab[name] ? { state: nestedByTab[name] } : null) }))
  const index = routes.findIndex((r) => r.name === focus)
  const history = ['index', ...visited.filter((n) => n !== 'index')].map((n) => ({ type: 'route', key: `${n}-tab` }))
  return { key: 'tabs', routeKeySeq: 9, index, routeNames: NAMES, type: 'tab', stale: false, routes, history }
}

const setup = (backBehavior: 'firstRoute' | 'fullHistory') => {
  const original = TabRouter({ backBehavior } as never) as never
  const router = { ...(original as object), ...tabRouterOverride(original) } as never as {
    getStateForAction: (s: unknown, a: unknown, o: unknown) => { state: any } | string | null
  }
  const result = (s: unknown, a: unknown) => router.getStateForAction(s, a, OPTS) as { state: any; browserHistory?: { type: string } }
  const run = (s: unknown, a: unknown) => result(s, a).state
  return { run, result }
}
const link = (name: string, state?: unknown, type = 'NAVIGATE') => ({ type, payload: { name, params: {}, ...(state ? { state } : null) } })
const nestedOf = (state: any, name: string) => state.routes.find((r: any) => r.name === name)?.state
const names = (s: any) => s?.routes.map((r: any) => r.name)

describe.each(['firstRoute', 'fullHistory'] as const)('tabRouterOverride (%s)', (bb) => {
  const { run } = setup(bb)
  const from = (extra: Record<string, Nested | undefined>, visited: string[]) => tabsState('index', extra, visited)

  it('a link into an unmounted tab is [target]', () => {
    const next = run(from({}, ['index']), link('workouts', marked(stack(['x']))))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['x'])
  })

  it('a link into a tab resting on [index] is [target], not a push', () => {
    const next = run(from({ workouts: stack(['index']) }, ['index', 'workouts']), link('workouts', marked(stack(['index', 'x']))))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['x'])
    expect(next.index).toBe(1)
  })

  it('a link into a leftover stack that starts off-root is [target]', () => {
    const next = run(from({ workouts: linked(stack(['x', 'y'])) }, ['index', 'workouts']), link('workouts', marked(stack(['y']))))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['y'])
  })

  it('tags the stack a link opens, and the tag survives a push on the real StackRouter', () => {
    const next = run(from({}, ['index']), link('workouts', marked(stack(['index', 'x']))))
    const opened = nestedOf(next, 'workouts')
    expect(opened.lyftrOpenedByLink).toBe(true)
    const stackRouter = StackRouter({})
    const pushed = stackRouter.getStateForAction(opened, { type: 'PUSH', payload: { name: 'y' } } as never, { routeNames: ['index', 'x', 'y'], routeParamList: {}, routeGetIdList: {} } as never) as any
    expect(names(pushed.state ?? pushed)).toEqual(['x', 'y'])
    expect((pushed.state ?? pushed).lyftrOpenedByLink).toBe(true)
  })

  it('a link into a mid-task tab pushes on top and keeps the stack', () => {
    const next = run(from({ workouts: stack(['index', 'x']) }, ['index', 'workouts']), link('workouts', marked(stack(['index', 'x', 'y']))))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['index', 'x', 'y'])
  })

  it('keeps only the focused route of a multi-route resolved state, marker stripped by the router', () => {
    const next = run(from({}, ['index']), link('workouts', marked(stack(['index', 'x']))))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['x'])
    expect(nestedOf(next, 'workouts').index).toBe(0)
    expect(nestedOf(next, 'workouts').__internal__routerActionState).toBeUndefined()
  })

  it('the marker stays on a rewritten payload.state, or the router would ignore it', () => {
    const original = TabRouter({ backBehavior: bb } as never) as any
    const spy = jest.spyOn(original, 'getStateForAction') as jest.SpyInstance<any, any[]>
    const router = { ...original, ...tabRouterOverride(original) }
    router.getStateForAction(tabsState('index'), link('workouts', marked(stack(['index', 'x']))), OPTS)
    expect(spy.mock.calls[0][1].payload.state.__internal__routerActionState).toBe(true)
  })

  it('puts the origin right before the target in history, once', () => {
    const start = tabsState('programs', {}, ['index', 'programs'])
    const next = run(start, link('workouts', marked(stack(['x']))))
    const keys = next.history.map((h: any) => h.key)
    expect(keys.slice(-2)).toEqual(['programs-tab', next.routes[next.index].key])
    expect(keys.filter((k: string) => k === 'programs-tab')).toHaveLength(1)
  })

  it('does not duplicate the origin when it is already the entry before the target', () => {
    const next = run(tabsState('index'), link('workouts', marked(stack(['x']))))
    const keys = next.history.map((h: any) => h.key)
    expect(keys.filter((k: string) => k === 'index-tab')).toHaveLength(1)
    expect(keys[keys.length - 1]).toBe(next.routes[next.index].key)
  })

  it('GO_BACK from the target returns to the origin tab', () => {
    const start = tabsState('programs', {}, ['index', 'programs'])
    const linked = run(start, link('workouts', marked(stack(['x']))))
    const back = run(linked, { type: 'GO_BACK' })
    expect(back.routes[back.index].name).toBe('programs')
  })

  it('a plain switch leaves the history to the platform backBehavior', () => {
    const start = tabsState('programs', {}, ['index', 'programs'])
    const original = TabRouter({ backBehavior: bb } as never) as any
    const expected = original.getStateForAction(start, link('workouts'), OPTS).state.history.map((h: any) => h.key)
    const next = run(start, link('workouts'))
    expect(next.history.map((h: any) => h.key)).toEqual(expected)
    if (bb === 'firstRoute') expect(expected).not.toContain('programs-tab')
  })

  it('a plain switch to a stack a link left resets it', () => {
    const next = run(from({ workouts: linked(stack(['x'])) }, ['index', 'workouts']), link('workouts'))
    expect(nestedOf(next, 'workouts')).toBeUndefined()
  })

  it('a plain switch keeps a cold deep link\'s stack, which also lacks its root', () => {
    const next = run(from({ workouts: stack(['x']) }, ['index', 'workouts']), link('workouts'))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['x'])
  })

  it('a plain switch to a tab holding [index, x] keeps it', () => {
    const start = tabsState('programs', { workouts: stack(['index', 'x']) }, ['index', 'programs', 'workouts'])
    const next = run(start, link('workouts', undefined, 'JUMP_TO'))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['index', 'x'])
  })

  it('actions on the focused tab are untouched', () => {
    const start = tabsState('workouts', { workouts: stack(['x']) }, ['index', 'workouts'])
    const next = run(start, link('workouts', marked(stack(['index', 'y']))))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['index', 'y'])
  })

  it('resetTabToRoot clears that tab only and is handled even with nothing to clear', () => {
    const start = tabsState('workouts', { workouts: stack(['x']), index: stack(['index', 'z']) }, ['index', 'workouts'])
    const next = run(start, resetTabToRoot('workouts'))
    expect(nestedOf(next, 'workouts')).toBeUndefined()
    expect(names(nestedOf(next, 'index'))).toEqual(['index', 'z'])
    expect(run(next, resetTabToRoot('workouts'))).toBeTruthy()
  })

  it('resetTabToRoot drops the route params that would reopen the old screen', () => {
    const start = tabsState('workouts', { workouts: linked(stack(['x'])) }, ['index', 'workouts'])
    start.routes[1] = { ...start.routes[1], params: { screen: 'x', params: { id: '7' }, id: '7' } } as never
    const next = run(start, resetTabToRoot('workouts'))
    expect(next.routes[1].params).toBeUndefined()
    expect(next.routes[1].state).toBeUndefined()
  })
})

describe('a stack the onboarding redirect opened', () => {
  const { run } = setup('firstRoute')

  it('is marked as a link\'s, so a switch to it or a re-tap returns to the root', () => {
    const start = tabsState('workouts', { workouts: stack(['x']) }, ['index', 'workouts'])
    const marked = run(start, markTabLinked('workouts'))
    expect(names(nestedOf(marked, 'workouts'))).toEqual(['x'])
    const dispatch = jest.fn()
    tabPressListener({ navigation: { getState: () => marked, dispatch }, route: { key: 'workouts-tab', name: 'workouts' } }).tabPress({ preventDefault: () => {} })
    expect(dispatch).toHaveBeenCalledWith(resetTabToRoot('workouts'))
  })

  it('is only marked when the layout expected it, and once', () => {
    const dispatch = jest.fn()
    markRedirectedStack({ dispatch }, 'workouts')
    expect(dispatch).not.toHaveBeenCalled()
    expectRedirectedStack(true)
    markRedirectedStack({ dispatch }, 'workouts')
    markRedirectedStack({ dispatch }, 'workouts')
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(dispatch).toHaveBeenCalledWith(markTabLinked('workouts'))
  })
})

describe('tabPressListener', () => {
  const press = (tabs: ReturnType<typeof tabsState>, routeKey: string, name: string) => {
    const dispatch = jest.fn()
    const e = { preventDefault: jest.fn() }
    tabPressListener({ navigation: { getState: () => tabs, dispatch }, route: { key: routeKey, name } }).tabPress(e)
    return { dispatch, e }
  }

  it('prevents the default and resets a focused stack a link left', () => {
    const { dispatch, e } = press(tabsState('workouts', { workouts: linked(stack(['x'])) }, ['index', 'workouts']), 'workouts-tab', 'workouts')
    expect(e.preventDefault).toHaveBeenCalled()
    expect(dispatch).toHaveBeenCalledWith(resetTabToRoot('workouts'))
  })

  it.each([
    ['a focused tab that starts at its root', tabsState('workouts', { workouts: stack(['index', 'x']) }, ['index', 'workouts']), 'workouts'],
    ['an unfocused tab', tabsState('index', { workouts: linked(stack(['x'])) }, ['index', 'workouts']), 'workouts'],
    ['a focused cold deep link', tabsState('workouts', { workouts: stack(['x']) }, ['index', 'workouts']), 'workouts'],
  ])('does nothing for %s', (_label, tabs, name) => {
    const { dispatch, e } = press(tabs, `${name}-tab`, name)
    expect(e.preventDefault).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
  })
})

// The Plan, History and Exercises switch: a move between folders (and one page in them), not a link.
describe.each(['firstRoute', 'fullHistory'] as const)('showPart (%s)', (bb) => {
  const { run, result } = setup(bb)
  const shown = (s: any) => s.routes[s.index].name

  it('switches to a folder not opened yet, on the page asked for', () => {
    const next = run(tabsState('programs', {}, ['index', 'programs']), showPart('workouts', 'exercises'))
    expect(shown(next)).toBe('workouts')
    expect(names(nestedOf(next, 'workouts'))).toEqual(['index', 'exercises'])
    expect(nestedOf(next, 'workouts')).toMatchObject({ index: 1, stale: true })
  })

  it('puts a stack that holds only parts on the one asked for, keeping the pages they share', () => {
    const open = stack(['index', 'exercises'])
    const next = run(tabsState('programs', { workouts: open }, ['index', 'programs', 'workouts']), showPart('workouts'))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['index'])
    expect(nestedOf(next, 'workouts').routes[0].key).toBe(open.routes[0].key)
  })

  it('adds a browser history entry for a part above the root of the folder on screen', () => {
    const open = tabsState('workouts', { workouts: stack(['index']) }, ['index', 'workouts'])
    expect(result(open, showPart('workouts', 'exercises')).browserHistory).toEqual({ type: 'push' })
  })

  it('leaves a task under way as it is', () => {
    const next = run(tabsState('programs', { workouts: stack(['index', 'x']) }, ['index', 'programs', 'workouts']), showPart('workouts'))
    expect(shown(next)).toBe('workouts')
    expect(names(nestedOf(next, 'workouts'))).toEqual(['index', 'x'])
  })

  it('drops the stack a link left', () => {
    const next = run(tabsState('programs', { workouts: linked(stack(['x'])) }, ['index', 'programs', 'workouts']), showPart('workouts'))
    expect(names(nestedOf(next, 'workouts'))).toEqual(['index'])
  })
})
