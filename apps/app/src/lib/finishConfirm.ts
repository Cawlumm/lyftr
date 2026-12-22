import type { TFunction } from 'i18next'

// Only completed sets are saved, so both layouts' Finish sheets say what is dropped, or offer Discard when nothing is done.
// done/total count working sets (what the screen shows); `saved` is every ticked set, warm-ups
// included, because those are saved too: a session with only warm-ups ticked is not empty.
export function finishConfirmCopy(t: TFunction, done: number, total: number, saved = done, name = '') {
  if (saved === 0) {
    return {
      nothingToSave: true,
      title: t('workouts.active.nothingToSave.title'),
      message: t('workouts.active.nothingToSave.message'),
      confirmLabel: t('workouts.active.nothingToSave.confirm'),
    }
  }
  const unfinished = total - done
  // It asks only when sets are open; with all done the sheet is there for the saving and its failure.
  if (done === 0 || unfinished <= 0) {
    return {
      nothingToSave: false,
      title: t('workouts.active.finishConfirm.title', { name }),
      message: done === 0 ? t('workouts.active.finishConfirm.warmupsOnly') : t('workouts.active.finishConfirm.message', { done, count: total }),
      confirmLabel: t('workouts.active.finish'),
    }
  }
  return {
    nothingToSave: false,
    title: t('workouts.active.finishConfirm.openTitle', { count: unfinished }),
    message: t('workouts.active.finishConfirm.saved', { count: saved }),
    confirmLabel: t('workouts.active.finish'),
  }
}
