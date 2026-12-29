import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useAsyncAction, useTranslation } from '@lyftr/shared'
import { AppText, Sheet, SheetHead } from '../ui'
import { NumberLine } from '../ui/NumberLine'
import { orAway, PadFoot, PadScroll, usePad, useFoot } from '../ui/Pad'
import { numberRule } from '../ui/numberRule'
import { useSettingsStore } from '../../lib/lyftr'
import { useOnPhone } from '../../lib/onPhone'
import { whole } from './words'

const KEYS = ['calorie_target', 'protein_target', 'carb_target', 'fat_target'] as const
type Key = typeof KEYS[number]

// The day's targets, where they are seen. Only what was changed here is saved.
export function TargetsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const settings = useSettingsStore((s) => s.settings)
  // On the phone a target can be taken away again: 0 is none.
  const onPhone = useOnPhone()
  // Over a failed read the figures are defaults, not the person's: nothing is offered to change.
  const unread = useSettingsStore((s) => s.loadFailed)
  const [values, setValues] = useState<Partial<Record<Key, string>>>({})
  const pad = usePad(KEYS)
  const typing = useFoot(pad).away
  // Numbers nobody chose are not filled in, so any number typed is saved, the handed one too.
  const unchosen = settings.targets_chosen === false
  const value = (k: Key) => values[k] ?? (unchosen ? '' : String(settings[k] ?? 0))
  const save = useAsyncAction(async () => {
    const patch = Object.fromEntries(Object.entries(values)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => [k, Math.round(Number(v))])
      .filter(([k, v]) => Number.isFinite(v) && (v as number) >= (onPhone ? 0 : 1) && (unchosen || v !== settings[k as Key])))
    if (Object.keys(patch).length) await useSettingsStore.getState().update(patch)
    onClose()
  }, t('common.saveFailed'))

  useEffect(() => {
    if (open) { setValues({}); pad.close(); save.reset() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const names: Record<Key, [string, string]> = {
    calorie_target: [t('food.diary.calories'), t('food.add.kcalUnit')],
    protein_target: [t('food.macro.protein'), t('food.day.gramsProtein')],
    carb_target: [t('food.macro.carbs'), t('food.day.gramsCarbs')],
    fat_target: [t('food.macro.fat'), t('food.day.gramsFat')],
  }
  // Every way out saves. After a refusal the next one leaves.
  const close = () => { if (save.error) onClose(); else void save.run() }
  const fromMacros = Number(value('protein_target')) * 4 + Number(value('carb_target')) * 4 + Number(value('fat_target')) * 9

  return (
    <Sheet open={open} onClose={orAway(pad, close)}>
      <SheetHead title={t('food.day.targets')} onClose={typing ? undefined : close} closeLabel={t('common.done')} />
      <PadScroll pad={pad} style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
        {unread ? <AppText variant="body" className="px-[22px]">{t('food.day.targetsUnread')}</AppText> : KEYS.map((k, i) => (
          <NumberLine
            key={k}
            size={i ? 32 : 54}
            rule={{ ...numberRule('kcal'), step: i ? 5 : 50, max: i ? 2000 : 20000 }}
            value={value(k)}
            onChange={(v) => setValues((all) => ({ ...all, [k]: v }))}
            name={names[k][0]}
            unit={names[k][1]}
            pad={pad}
            id={k}
          />
        ))}
        <View className="px-[22px] pt-2">
          {unread || (unchosen && !fromMacros) ? null : <AppText variant="caption">{t('food.day.addUpTo', { kcal: whole(fromMacros) })}</AppText>}
          {onPhone && !unread ? <AppText variant="caption">{t('food.phone.noTarget')}</AppText> : null}
          {save.error ? <AppText variant="caption" color="error" accessibilityRole="alert">{save.error}</AppText> : null}
        </View>
      </PadScroll>
      <PadFoot pad={pad} onPress={close} onlyTyping />
    </Sheet>
  )
}
