import type { ReactNode } from 'react'
import { Image, View, type ImageSourcePropType } from 'react-native'
import { AppText } from '../ui'

/** What has happened, said in the middle of a page: a felt object, one line, what follows. */
export function DoneState({ picture, title, children }: { picture: ImageSourcePropType; title: string; children?: ReactNode }) {
  return (
    <View className="items-center gap-2 py-4">
      <Image source={picture} accessible={false} alt="" resizeMode="contain" style={{ width: 170, height: 170 }} />
      <AppText variant="title" headingLevel={1} className="text-center">{title}</AppText>
      {children}
    </View>
  )
}
