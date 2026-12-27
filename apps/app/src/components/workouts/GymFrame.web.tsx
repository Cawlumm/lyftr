import { useEffect, useRef, type ReactNode } from 'react'
import { Modal, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useMotion } from '../../lib/useMotion'
import { KeepAwakeNotice } from './KeepAwakeNotice'

const DIALOG = 'dialog'

// On web the gym overlay is a modal dialog over the whole app, as the Vite page was: RN Modal
// gives it role=dialog, aria-modal, a Tab trap, focus handed back on close, and Escape, which
// minimizes. From lg it is no dialog: the workout fills the page beside the side column, with the plate
// and the list side by side.
//
// Back policy: browser Back leaves gym mode exactly as Minimize does. The session lives in the
// store, not the route, and the bar's plate resumes it. Back either pops /workouts/active off
// the workouts stack (unmounting this) or, when the pill brought you across tabs, refocuses the
// previous tab while this screen stays mounted. Tab screens are not unmounted on blur
// (https://reactnavigation.org/docs/navigation-lifecycle/) and a Modal portals to the body, so
// the dialog is shown only while its screen is focused, or Back would change the URL under a
// dialog that never moved.
export function GymFrame({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation()
  const focused = useIsFocused()
  const { lg } = useBreakpoint()
  const { reduced } = useMotion()
  // Beside the side column there is no dialog to catch Escape, so it is heard here. A sheet or menu
  // that is open takes its own.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!lg || !focused) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) close.current()
    }
    document.addEventListener('keyup', onKey)
    return () => document.removeEventListener('keyup', onKey)
  }, [lg, focused])
  if (!focused) return null
  // A wide window keeps its side column: the workout fills the page beside it.
  if (lg) {
    return (
      <View
        testID="gym-panel"
        {...({ role: DIALOG, 'aria-label': t('gym.workout') } as object)}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 }}
        className="bg-surface-base"
      >
        {children}
        <KeepAwakeNotice inOverlay />
      </View>
    )
  }
  return (
    <Modal
      visible
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
      {...({ 'aria-label': t('gym.workout') } as object)}
    >
      <View testID="gym-panel" className="flex-1 bg-surface-base">
        {children}
        <KeepAwakeNotice inOverlay />
      </View>
    </Modal>
  )
}
