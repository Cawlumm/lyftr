// The goal pages as their routes mount them.
import { useOpened } from './cards'
import { GoalScreen as Goal } from './GoalScreen'
import { StartScreen as Start } from './StartScreen'

export function GoalScreen() {
  useOpened()
  return <Goal />
}

export function StartScreen() {
  useOpened()
  return <Start />
}
