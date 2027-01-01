import { outboxBackoffMs } from '@lyftr/shared'
import { serverAnswers } from './lyftr'
import { isForeground, onForeground } from './outboxTriggers'

// For a page that could not be read. The phone does not say when the network is back, so while the app
// is in front the server is asked now and then whether it is there; the first answer reads the page
// again, once. An answering server whose pages still fail is not asked on and on: the next try is on
// coming back to the app, or the page's own button.
export function whenBack(read: () => unknown): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let round = 0
  const ask = (failures: number) => {
    clearTimeout(timer)
    const mine = ++round
    timer = setTimeout(async () => {
      const there = isForeground() && await serverAnswers()
      if (mine !== round) return
      if (there) read()
      else ask(1)
    }, outboxBackoffMs(failures))
  }
  ask(0)
  const stop = onForeground(() => { read(); ask(0) })
  return () => { round++; clearTimeout(timer); stop() }
}
