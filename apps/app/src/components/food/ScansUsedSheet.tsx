import { useRef } from 'react'
import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useSentLimits } from '../../shop'
import { Button, Sheet, SheetHead } from '../ui'

/** The day's free packets are looked up. Each way on runs once the sheet is gone. */
export function ScansUsedSheet({ open, onClose, onSearch, onPro }: { open: boolean; onClose: () => void; onSearch: () => void; onPro: () => void }) {
  const { t } = useTranslation()
  const count = useSentLimits().scans_a_day ?? 0
  const next = useRef<(() => void) | null>(null)
  const leave = (then: () => void) => { next.current = then; onClose() }
  return (
    <Sheet open={open} onClose={onClose} onClosed={() => { const then = next.current; next.current = null; then?.() }}>
      <SheetHead title={t('food.scan.used', { count })} sub={t('food.scan.usedHint', { count })} onClose={onClose} />
      <View className="gap-2 px-[22px] pt-3">
        <Button size="pill" title={t('food.scan.byName')} onPress={() => leave(onSearch)} />
        <Button size="pill" variant="secondary" title={t('food.scan.withPro')} onPress={() => leave(onPro)} />
      </View>
    </Sheet>
  )
}
