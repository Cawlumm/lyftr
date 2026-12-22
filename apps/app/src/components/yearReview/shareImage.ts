import { captureRef } from 'react-native-view-shot'
import * as Sharing from 'expo-sharing'

export const SHARE_WIDTH = 1080
export const SHARE_HEIGHT = 1920

export interface PreparedImage {
  uri: string
}

export interface ShareImageInfo {
  year?: number
  kind: string
  /** The PNG's size, 1080x1920 when not said. */
  width?: number
  height?: number
}

// Native half; shareImage.web.ts is the browser's. The target is the ref of the on-screen View
// holding the card (collapsable={false}, or Android flattens it away and there is nothing to capture).
export async function prepareCardImage(target: unknown, info?: ShareImageInfo): Promise<PreparedImage> {
  const uri = await captureRef(target as Parameters<typeof captureRef>[0], {
    format: 'png',
    result: 'tmpfile',
    width: info?.width ?? SHARE_WIDTH,
    height: info?.height ?? SHARE_HEIGHT,
  })
  return { uri }
}

export async function shareCardImage(image: PreparedImage, opts: { dialogTitle: string }): Promise<void> {
  await Sharing.shareAsync(image.uri, { mimeType: 'image/png', dialogTitle: opts.dialogTitle, UTI: 'public.png' })
}

// The OS share sheet already offers "Save image", so native has no separate save.
export const saveCardImage = shareCardImage

export const canShareImageFiles = (): boolean => true
