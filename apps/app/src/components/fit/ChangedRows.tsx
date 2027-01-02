// The exercises of a changed day, with the numbers its workout starts with.
import { View } from 'react-native'
import { activeSessionExercisesForDay, plannedLifts, useTranslation, weightShort, type ProgramDay } from '@lyftr/shared'
import type { ChangedLift } from '@lyftr/shared/src/pro/types'
import { changedSession, type ShownDay } from '@lyftr/shared/src/pro/week'
import { lastTimesNow, useLastSets, useSettingsStore } from '../../lib/lyftr'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { AppText } from '../ui'
import { LiftRow, useRowText } from '../train/LiftRow'
import { SupersetList } from '../workouts/SupersetReadOnly'
import { linesOf } from './words'

/** `plan` are the program's own days, which say what a changed row was. */
export function ChangedRows({ day, plan }: { day: ShownDay; plan: ProgramDay[] }) {
  const { t } = useTranslation()
  const unit = useDisplayUnit()
  const under = { paddingLeft: useRowText() }
  // In the order of the day's rows.
  const lines = linesOf(day, plan, weightShort(unit), t)
  const settings = useSettingsStore((s) => s.settings)
  // Read so that "last time" arriving redraws what Start would fill in.
  useLastSets((s) => s.last)
  const lifts = plannedLifts(changedSession(day, activeSessionExercisesForDay(day), lastTimesNow(), settings))
  return (
    <SupersetList
      rows={day.exercises}
      restOn={settings.rest_enabled ?? true}
      renderMember={(row, slot) => (
        <View className={slot.grouped ? 'px-2' : ''}>
          {lifts[slot.index] ? <LiftRow lift={lifts[slot.index]} href={`/programs/exercise/${row.exercise_id}`} /> : null}
          {lines[slot.index]?.was ? <AppText variant="caption" color="secondary" className="pb-1" style={under}>{t('fit.was', { what: lines[slot.index].was })}</AppText> : null}
          {(row as ChangedLift).standsFor ? lines[slot.index]?.why.slice(0, 1).map((why) => <AppText key={why} variant="caption" color="secondary" className="pb-1" style={under}>{why}</AppText>) : null}
        </View>
      )}
    />
  )
}
