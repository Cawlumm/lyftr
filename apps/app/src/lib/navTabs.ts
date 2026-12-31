// The buttons of the bar and which folders under app/(tabs) light each one. The one place that knows
// it: folders and addresses stayed when five tabs became four (programs and weight are their own
// stacks without a button), so "which button is this" is asked here and nowhere else.
import { useSettingsStore } from './lyftr'
import { Apple, ChartLine, Dumbbell, House, type LucideIcon } from '../components/ui/icons'

export type NavKey = 'home' | 'train' | 'food' | 'progress'

export interface NavTab {
  key: NavKey
  label: 'nav.home' | 'nav.train' | 'nav.food' | 'nav.progress'
  icon: LucideIcon
  /** The tab's first page. */
  href: '/' | '/programs' | '/nutrition' | '/progress'
  /** The route folders that light this button. The first holds the first page. */
  routes: readonly [string, ...string[]]
}

export const NAV_TABS: readonly NavTab[] = [
  { key: 'home', label: 'nav.home', icon: House, href: '/', routes: ['index'] },
  { key: 'train', label: 'nav.train', icon: Dumbbell, href: '/programs', routes: ['programs', 'workouts'] },
  { key: 'food', label: 'nav.food', icon: Apple, href: '/nutrition', routes: ['nutrition'] },
  { key: 'progress', label: 'nav.progress', icon: ChartLine, href: '/progress', routes: ['progress', 'weight'] },
]

// With food not tracked its button goes, and the bar shares its width among what is left. The pages
// stay where they are, and so does everything logged. With body weight hidden, Progress keeps only
// its first page: a press opens Training instead of the weight page that was on screen last (the
// /weight address still works, as the food page's does).
export function useNavTabs(): readonly NavTab[] {
  const foodHidden = useSettingsStore((s) => !!s.settings.food_hidden)
  const weightHidden = useSettingsStore((s) => !!s.settings.weight_hidden)
  if (!foodHidden && !weightHidden) return NAV_TABS
  return NAV_TABS
    .filter((tab) => !(foodHidden && tab.key === 'food'))
    .map((tab) => (weightHidden && tab.key === 'progress' ? { ...tab, routes: ['progress'] as const } : tab))
}

export const navTabFor = (route: string): NavTab | undefined => NAV_TABS.find((tab) => tab.routes.includes(route))

/** A part of a tab that has parts, drawn as the switch under its title. */
export interface NavPart {
  /** The folder it lives in, and the screen above that folder's root, if it is not the root. */
  route: string
  screen?: string
  href: string
}

export const TRAIN_PARTS = {
  plan: { route: 'programs', href: '/programs' },
  history: { route: 'workouts', href: '/workouts' },
  exercises: { route: 'workouts', screen: 'exercises', href: '/workouts/exercises' },
} as const satisfies Record<string, NavPart>

export const PROGRESS_PARTS = {
  training: { route: 'progress', href: '/progress' },
  body: { route: 'weight', href: '/weight' },
} as const satisfies Record<string, NavPart>
