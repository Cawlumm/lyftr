import { Linking, Pressable, View } from 'react-native'
import { AppText, interactive } from '../ui'
import { linkProps } from '../ui/link'
import { useTheme } from '../../theme/useTheme'

/** Names that open a page outside the app, below the text they belong to. */
export function OutsideLinks({ links }: { links: readonly (readonly [name: string, url: string])[] }) {
  const { colors } = useTheme()
  return (
    <View className="flex-row flex-wrap gap-x-5">
      {links.map(([name, url]) => (
        <Pressable
          key={url}
          {...linkProps(url, () => { Linking.openURL(url).catch(() => {}) })}
          className={`min-h-11 min-w-11 justify-center rounded-lg active:opacity-60 ${interactive('hover:opacity-70')}`}
        >
          <AppText variant="bodySemibold" style={{ color: colors.teal }}>{name}</AppText>
        </Pressable>
      ))}
    </View>
  )
}
