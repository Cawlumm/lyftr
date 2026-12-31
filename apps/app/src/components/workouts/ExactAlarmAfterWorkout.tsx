import { useEffect, useRef, useState } from 'react'
import { useFinished } from '../../lib/finished'
import { useWorkoutSession } from '../../lib/lyftr'
import { restAlertExactDue } from '../../lib/restAlert'
import { ExactAlarmSheet } from '../settings/ExactAlarmSheet'

// Exact alarms for someone who turned the rest alert on at the first rest: not explained there, in
// the middle of a workout, but once its finish page is left. Who was asked before, or never allowed
// notifications, is not asked here (restAlertExactDue).
export function ExactAlarmAfterWorkout() {
  const onFinishPage = useFinished((s) => s.finish !== null)
  const running = useWorkoutSession((s) => s.session !== null)
  const wasOnIt = useRef(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (onFinishPage) { wasOnIt.current = true; return }
    if (!wasOnIt.current) return
    wasOnIt.current = false
    let live = true
    void restAlertExactDue().then((due) => { if (live && due) setOpen(true) })
    return () => { live = false }
  }, [onFinishPage])

  return <ExactAlarmSheet open={open && !running} onDone={() => setOpen(false)} />
}
