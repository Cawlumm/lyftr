import { View } from 'react-native'
import { router } from 'expo-router'
import { nameInitial, useTranslation } from '@lyftr/shared'
import { AppText, Icon, Menu } from '../ui'
import { ChevronsUpDown, LogOut, Moon, Sun, User } from '../ui/icons'
import { useAuthStore, useDisplayName } from '../../lib/lyftr'
import { useTheme } from '../../theme/useTheme'
import { useSignOut } from './useSignOut'

// The sidebar's footer: who is signed in, and the account actions the Vite shell's avatar menu
// held (Settings, theme, sign out). The trigger shows the name and email, so its accessible name
// starts with the visible name (WCAG 2.5.3 Label in Name).
export function UserMenu() {
  const { t } = useTranslation()
  const { colors, isDark, toggle } = useTheme()
  const email = useAuthStore((s) => s.user?.email)
  const signOut = useSignOut()
  const name = useDisplayName()

  const items = [
    { label: t('nav.settings'), icon: User, onSelect: () => router.navigate('/settings') },
    { label: t(isDark ? 'nav.lightMode' : 'nav.darkMode'), icon: isDark ? Sun : Moon, onSelect: () => { void toggle() } },
    { label: t('nav.signOut'), icon: LogOut, destructive: true, onSelect: signOut.request },
  ]

  return (
    <>
    <Menu
      label={t('nav.userMenuNamed', { name })}
      items={items}
      align="start"
      className="w-full flex-row items-center gap-3 rounded-xl p-2"
    >
      <View className="h-9 w-9 items-center justify-center rounded-full bg-primary">
        <AppText variant="subheading" color="white">{nameInitial(name)}</AppText>
      </View>
      <View className="min-w-0 flex-1">
        <AppText variant="bodySemibold" numberOfLines={1}>{name}</AppText>
        {email ? <AppText variant="caption" color="secondary" numberOfLines={1}>{email}</AppText> : null}
      </View>
      <Icon icon={ChevronsUpDown} size="md" color={colors.txMuted} />
    </Menu>
    {signOut.sheet}
    </>
  )
}
