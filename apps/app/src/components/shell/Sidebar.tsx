import { useLayoutEffect } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { useTranslation } from '@lyftr/shared'
import { BarbellMark } from '../Logo'
import { AppText, Icon, interactive, isPlainClick, type Click } from '../ui'
import { useNavTabs } from '../../lib/navTabs'
import { LiveWorkout } from './LiveWorkout'
import { useTabPress } from './useTabPress'
import { useTheme } from '../../theme/useTheme'
import { SkipLink } from './SkipLink'
import { UserMenu } from './UserMenu'

export const SIDEBAR_WIDTH = 240

// RN's types have neither prop; react-native-web renders an <a href> with aria-current.
const navLinkProps = (href: string, current: boolean) => ({ href, 'aria-current': current ? 'page' : undefined }) as object

// The web tab bar at lg and up (Tabs tabBarPosition 'left'). Items are real links, so
// middle-click and "open in new tab" work, but a plain click goes through the navigator the way
// the default bar does: emit tabPress (a focused stack pops to its root on it), then switch tab.
// Following the href instead would rebuild the tab's stack from the URL and drop its history.
export function Sidebar(props: BottomTabBarProps) {
  const tabs = useNavTabs()
  const { t } = useTranslation()
  const { lit, press } = useTabPress(props)
  const { colors, accent } = useTheme()

  // ContentColumn's scrollBleed centres on the content area, which this narrows by its width.
  useLayoutEffect(() => {
    const root = document.documentElement.style
    root.setProperty('--shell-inset', `${SIDEBAR_WIDTH}px`)
    return () => { root.removeProperty('--shell-inset') }
  }, [])

  return (
    <View nativeID="app-sidebar" style={{ width: SIDEBAR_WIDTH }} className="h-full border-r border-surface-border bg-surface-raised px-3 pb-3 pt-5">
      <SkipLink />
      <View className="flex-row items-center gap-2.5 px-3 pb-6">
        <BarbellMark size={30} bar={colors.txPrimary} />
        <Text className="font-display-heavy text-[22px] text-tx-primary" style={{ letterSpacing: -0.4 }}>lyftr</Text>
      </View>
      <View role="navigation" aria-label={t('nav.primary')} className="flex-1 gap-1">
        {tabs.map((item) => {
          const focused = item.key === lit
          const onPress = (e: Click) => {
            if (!isPlainClick(e)) return
            e.preventDefault?.()
            press(item)
          }
          return (
            <Pressable
              key={item.key}
              accessibilityRole="link"
              onPress={onPress}
              className={`h-11 flex-row items-center gap-3 rounded-lg px-3 ${focused ? 'bg-brand-500/10' : ''} ${interactive(focused ? '' : 'hover:bg-surface-muted')}`}
              {...navLinkProps(item.href, focused)}
            >
              <Icon icon={item.icon} size="lg" color={focused ? accent : colors.txSecondary} strokeWidth={focused ? 2.5 : 2} />
              <AppText variant={focused ? 'bodySemibold' : 'body'} color={focused ? 'primary' : 'secondary'}>
                {t(item.label)}
              </AppText>
            </Pressable>
          )
        })}
      </View>
      {/* Home says it on its main button already: one button of that name on a page. */}
      {lit === 'home' ? null : <LiveWorkout as="line" />}
      <View className="border-t border-surface-border pt-3">
        <UserMenu />
      </View>
    </View>
  )
}
