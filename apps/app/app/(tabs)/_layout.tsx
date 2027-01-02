import { Platform } from 'react-native'
import { Tabs } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../src/theme/useTheme'
import { Sidebar } from '../../src/components/shell/Sidebar'
import { MascotPeek } from '../../src/components/mascot'
import { PageLoad } from '../../src/components/shell/PageLoad'
import { TabBar, useBarPlacement } from '../../src/components/shell/TabBar'
import { TabBarInsetContext } from '../../src/components/shell/barLayout'
import { FirstPage } from '../../src/lib/opening'
import { tabPressListener, tabRouterOverride } from '../../src/lib/tabStacks'

export default function TabsLayout() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  // Web at lg and up gets a sidebar; phones, tablets below lg and native get the floating bar.
  const placement = useBarPlacement()
  const sidebar = placement.mode === 'side'
  return (
    <TabBarInsetContext.Provider value={placement.inset}>
      <Tabs
        // Cross-tab links, tab switches and re-taps: the rule lives in lib/tabStacks.
        UNSTABLE_router={tabRouterOverride}
        screenListeners={tabPressListener}
        // Home says itself when it is drawn.
        screenLayout={({ route, children }) => <FirstPage wait={route.name === 'index'}><PageLoad>{children}</PageLoad></FirstPage>}
        // A tab switch is a browser history entry on the web, as a link click is on any site, so
        // Back and Forward walk between tabs. The default only pushes the first switch away from
        // Home and replaces after that. Native keeps the default (Android's back button).
        backBehavior={Platform.OS === 'web' ? 'fullHistory' : undefined}
        // Which folders light which button is lib/navTabs'; both bars read it.
        tabBar={(props) => (sidebar ? <Sidebar {...props} /> : <TabBar {...props} placement={placement} />)}
        screenOptions={{
          headerShown: false,
          // The navigator's own is grey, and shows while a tab's screen changes.
          sceneStyle: { backgroundColor: colors.base },
          ...(sidebar ? { tabBarPosition: 'left' as const } : null),
        }}
      >
        <Tabs.Screen name="index" options={{ title: t('nav.home') }} />
        <Tabs.Screen name="programs" options={{ title: t('nav.train') }} />
        <Tabs.Screen name="workouts" options={{ title: t('nav.train') }} />
        <Tabs.Screen name="nutrition" options={{ title: t('nav.food') }} />
        <Tabs.Screen name="progress" options={{ title: t('nav.progress') }} />
        <Tabs.Screen name="weight" options={{ title: t('nav.progress') }} />
        {/* Behind the picture on Home and in the sidebar's user menu: a route with no button. */}
        <Tabs.Screen name="settings" />
      </Tabs>
      <MascotPeek bottom={placement.inset + 8} />
    </TabBarInsetContext.Provider>
  )
}
