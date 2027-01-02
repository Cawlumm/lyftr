import { Text, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { HIDDEN } from '../ui/hidden'
import { INK, YELLOW } from './colors'

/** The small mark on what Pro opens. What it stands on says "Pro" to a screen reader itself. */
export function ProMark({ tight = false }: { tight?: boolean }) {
  const { t } = useTranslation()
  return (
    <View {...HIDDEN} testID="pro-mark" className={`justify-center rounded-md ${tight ? 'px-0.5' : 'px-1'}`} style={{ backgroundColor: YELLOW }}>
      <Text maxFontSizeMultiplier={1.1} className="font-sans-heavy text-[11px] leading-[16px]" style={{ color: INK }}>{t('pro.tablePro')}</Text>
    </View>
  )
}
