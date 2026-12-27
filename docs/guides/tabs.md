# Tabs and cross-tab links

**The rule: a link into another tab opens its target as that tab's whole stack, so Back returns to the tab the link came from, and no tab is ever left stranded on the stack such a link opened.**

Each tab is a Stack. Left alone, expo-router resolves a link into an unvisited tab to `[target]` and into a visited one to `[index, target]`, so the same card's Back went to Home or to the list depending on history, and `[target]` stuck: the tab showed the detail on every later visit and re-tapping could not pop it (#301).

- **Four buttons, six folders: `apps/app/src/lib/navTabs.ts`** says which folder under `app/(tabs)` lights which button (Train is `programs` and `workouts`, Progress is `progress` and `weight`; `settings` has none). Folders and addresses did not move. Both bars (`components/shell/TabBar.tsx`, `Sidebar.tsx`) read it and press through `useTabPress`: a button returns to the folder it last showed, and pressed while lit goes to its first page.
- The parts of a tab (Plan, History, Exercises; Training, Body weight) are moves in the tab navigator, not links: `showPart` in `tabStacks.ts`. It puts a folder on the part asked for, and leaves a folder with a form or a workout open as it is.
- The phone bar floats over the page. A scroller or pinned footer in a tab leaves `useTabBarInset()` room (`components/shell/barLayout.ts`).
- **Single point of truth: `apps/app/src/lib/tabStacks.ts`**, wired as `UNSTABLE_router` + `screenListeners` on `<Tabs>` in `app/(tabs)/_layout.tsx`. Call sites do nothing special: a plain `router.navigate(href)` (or a `linkProps`/`Link` href) into another tab gets the rule.
  - A link into a tab at rest (no stack, only its root, or a stack a link left) makes it `[target]`, tagged as opened by a link, and the origin tab goes into the tab history just before it, so Back (in-app, Android hardware, browser) returns there. A tab-bar switch keeps the platform `backBehavior` (native `firstRoute`: Back goes Home).
  - A tab mid-task (its root plus more screens: an edit form, the active workout) keeps its stack and the link pushes on top: clearing it would drop unsaved work.
  - Switching to, or re-tapping, a tab still on a stack a link opened resets it to the root. Every other stack is kept on switch (HIG) and a re-tap pops it as usual, including a cold deep link's `[target]` (a URL or refresh on `/workouts/new` is the user's own place; tab stacks have no `anchor`).
- Two stacks change without a tap on a tab or a link, and both say so to `tabStacks.ts`. The redirect out of onboarding into the first workout calls `expectRedirectedStack`, and the workout screen `markRedirectedStack`, so its stack counts as opened by a link and not as an address someone typed. Leaving a finished workout sends `resetTabToRoot`, so Workouts opens on its list.
- Use `router.navigate` for cross-tab links, not `push`: push puts a second copy on a tab mid-task.
- `UNSTABLE_router` is expo-router's (vendored React Navigation) router override; `tabStacks.test.ts` drives the real vendored `TabRouter`, so an upgrade that changes the action shapes fails there first. `e2e/tab-stacks.spec.ts` holds the web behaviour.
