import { useEffect, useState, type ReactNode } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { ownServerUrl, needsOwnServerUrl, useTranslation } from '@lyftr/shared'
import { useServerStore } from '../../lib/lyftr'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { AlertTriangle, ChevronDown, Server } from '../ui/icons'
import { PRESS, WEB_BUTTON, touchTarget } from '../ui/interaction'
import { serverDisclosureMode } from './serverDisclosure'

const BODY = 'PlusJakartaSans_600SemiBold'
const webTurn = (ms: number) => (Platform.OS === 'web' && ms ? ({ transitionProperty: 'transform', transitionDuration: `${ms}ms` } as object) : null)
const CONTENT_ID = 'server-disclosure-content'

function useMode() {
  const cloudOffered = useServerStore((s) => s.cloudOffered)
  const own = useServerStore(ownServerUrl)
  const urlStep = useServerStore(needsOwnServerUrl)
  const choice = useServerStore((s) => s.choice)
  const isHydrated = useServerStore((s) => s.isHydrated)
  return serverDisclosureMode({ platform: Platform.OS, cloudOffered, ownServerUrl: own, needsOwnServerUrl: urlStep, choice, isHydrated })
}

/** Whether this screen starts with the server: there is none yet, so nothing below it could work. Once it
 *  did, it stays that way, so what Connect found out is not moved from under the person's eyes. */
export function useServerFirst(): boolean {
  const { initialOpen } = useMode()
  const [first, setFirst] = useState(false)
  if (initialOpen && !first) setFirst(true)
  return first || initialOpen
}

// The server choice folded under one row: closed where the default server is fine, open where
// there is none. Open state follows the store but never closes itself, so a Connect that
// succeeds keeps its result on screen; for that the screen keeps this one element, wherever it
// moves it (`key`). `required` has no row: the content is the step.
export function ServerDisclosure({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { colors, brand } = useTheme()
  const motion = useMotion()
  const mode = useMode()

  const [latched, setLatched] = useState<boolean | null>(null)
  useEffect(() => {
    if (mode.initialOpen) setLatched(true)
  }, [mode.initialOpen])
  const open = latched ?? mode.initialOpen

  const label =
    mode.label === 'using'
      ? t('server.disclosure.using', { host: mode.host })
      : mode.label === 'selfHosting'
        ? t('server.disclosure.label')
        : t('server.settingsTitle')
  const showHost = mode.label === 'settingsTitle'
  const hostText = mode.host ?? t('server.defaultShort')
  const hit = touchTarget(0, 44)

  return (
    <View style={{ marginTop: 12 }}>
      {mode.required ? null : <Pressable
        onPress={() => setLatched(!open)}
        role={WEB_BUTTON}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        {...(Platform.OS === 'web' ? { 'aria-expanded': open, 'aria-controls': CONTENT_ID } : {})}
        className={`bg-surface-raised ${PRESS.row} ${hit.outer}`}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 12,
          minHeight: 44,
          paddingVertical: 12,
          paddingHorizontal: 15,
        }}
      >
        <Server size={16} color={colors.txMuted} strokeWidth={2} />
        <Text style={{ flex: 1, fontFamily: BODY, fontSize: 13, color: colors.txPrimary }}>{label}</Text>
        {mode.insecure ? <AlertTriangle size={13} color={brand.warning} strokeWidth={2.4} /> : null}
        {showHost ? (
          <Text
            numberOfLines={1}
            style={{ maxWidth: '45%', fontFamily: BODY, fontSize: 12, color: mode.insecure ? brand.warning : colors.txSecondary }}
          >
            {hostText}
          </Text>
        ) : null}
        <View style={[{ transform: [{ rotate: open ? '180deg' : '0deg' }] }, webTurn(motion.fast)]}>
          <ChevronDown size={14} color={colors.txMuted} strokeWidth={2.4} />
        </View>
      </Pressable>}
      {open || mode.required ? (
        <View nativeID={CONTENT_ID} style={{ marginTop: mode.required ? 0 : 8 }}>
          {children}
        </View>
      ) : null}
    </View>
  )
}
