import { useEffect, useRef, useState } from 'react'
import { AppState, Image, Linking, Modal, Platform, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { useTranslation } from '@lyftr/shared'
import { BRAND_IMAGES } from '../ui/brand'
import { X } from '../ui/icons'
import { AppText, Button } from '../ui'
import { Sky } from '../ui/Sky'
import { useCover } from '../mascot/covered'

const MASCOT = BRAND_IMAGES.mascotPacket

interface Props {
  onResult: (code: string) => void
  /** The person types the number under the bars instead. */
  onType: () => void
  onClose: () => void
}

// Native equivalent of web components/BarcodeScanner (react-zxing): a full-screen
// camera that resolves the first decoded EAN/UPC barcode exactly once, then hands the
// code back to LogFood (→ foodAPI.barcode). Web buzzed via navigator.vibrate on a hit;
// here that's a success haptic. Rendered inside a Modal so it fully covers the tab bar.
export function BarcodeScanner({ onResult, onType, onClose }: Props) {
  const { t } = useTranslation()
  useCover(true)
  const [permission, requestPermission, readPermission] = useCameraPermissions()
  const resolvedRef = useRef(false)
  const [torch, setTorch] = useState(false)

  const handleScanned = ({ data }: { data: string }) => {
    if (resolvedRef.current || !data) return
    resolvedRef.current = true
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    onResult(data)
  }

  // Before the system has asked, this page has one button, which brings the question, and no way round it:
  // Apple's Human Interface Guidelines, Privacy, "Pre-alert screens". Every other way on comes after the
  // answer. Android may ask a second time. A browser has no such rule and no back gesture: it keeps the close.
  const answered = permission?.status === 'denied'
  const blocked = answered && !permission.canAskAgain
  // A question that could not be put leaves the same ways on as an answer.
  const [failed, setFailed] = useState(false)
  const waiting = !permission?.granted && !answered && !failed
  const asking = useRef(false)
  const ask = () => {
    if (asking.current) return
    asking.current = true
    requestPermission().catch(() => setFailed(true)).finally(() => { asking.current = false })
  }

  // Back from the phone's settings the answer may have changed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active' && blocked) readPermission().catch(() => {}) })
    return () => sub.remove()
  }, [blocked, readPermission])

  return (
    <Modal visible transparent={false} statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={onClose}>
      {/* A Modal is its own native view hierarchy with NO SafeAreaProvider from the app
          root, so SafeAreaView insets would be 0 and the close button would jam under the
          status bar (untappable). Nest a provider here — same rule as DateInput. */}
      <SafeAreaProvider>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          {permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={torch}
              barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
              onBarcodeScanned={handleScanned}
            />
          ) : (
            // Asked in our own words first, on the app's own page: the system's prompt comes on Continue.
            // The classes sit on a plain View: on the safe area they are not applied in the browser.
            <View className="flex-1 items-center justify-center bg-surface-base px-8">
              <Sky page />
              <Image source={MASCOT} accessible={false} alt="" style={{ width: 140, height: 140 }} resizeMode="contain" />
              <AppText variant="title" className="mt-3 text-center">
                {blocked ? t('food.scan.deniedTitle') : t('food.scan.askTitle')}
              </AppText>
              <AppText variant="body" color="secondary" className="mt-2 text-center">
                {blocked ? t('food.scan.deniedBody') : t('food.scan.askBody')}
              </AppText>
              <View className="mt-5 w-full gap-3">
                {blocked ? <Button title={t('food.scan.typeInstead')} onPress={onType} /> : <Button title={t('food.scan.continue')} onPress={ask} />}
                {blocked && Platform.OS !== 'web' ? <Button title={t('workouts.activity.openSettings')} variant="secondary" onPress={() => { void Linking.openSettings() }} /> : null}
                {!waiting && !blocked ? <Button title={t('food.scan.typeInstead')} variant="secondary" onPress={onType} /> : null}
              </View>
            </View>
          )}

          {permission?.granted ? (
            <SafeAreaView edges={['bottom']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} pointerEvents="box-none">
              <View className="flex-row flex-wrap justify-center gap-3 px-4 pb-4">
                {[
                  { title: t('food.scan.type'), on: false, press: onType },
                  { title: t('food.scan.light'), on: torch, press: () => setTorch((v) => !v) },
                ].map((b) => (
                  <Pressable
                    key={b.title}
                    accessibilityRole="button"
                    accessibilityState={{ selected: b.on }}
                    onPress={b.press}
                    className="min-h-14 min-w-[140px] items-center justify-center rounded-full px-5 active:opacity-70"
                    style={{ backgroundColor: b.on ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.18)' }}
                  >
                    <AppText variant="bodySemibold" color="white">{b.title}</AppText>
                  </Pressable>
                ))}
              </View>
            </SafeAreaView>
          ) : null}

          {/* Reticle + hint (non-interactive, so it never eats the close tap) */}
          {permission?.granted ? (
            <View style={StyleSheet.absoluteFill} className="items-center justify-center" pointerEvents="none">
              <View style={{ width: 260, height: 160, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)', borderRadius: 16 }} />
              <AppText variant="body" color="white" className="mt-4">{t('food.scan.point')}</AppText>
            </View>
          ) : null}

          {/* Close — topmost layer, below the status bar via the (now real) top inset */}
          {waiting && Platform.OS !== 'web' ? null : <SafeAreaView edges={['top']} style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 }} pointerEvents="box-none">
            <View className="flex-row justify-end px-4 pt-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('food.scan.close')}
                onPress={onClose}
                hitSlop={16}
                className="h-11 w-11 items-center justify-center rounded-full active:scale-90"
                style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}
              >
                <X size={24} color="#ffffff" strokeWidth={2.4} />
              </Pressable>
            </View>
          </SafeAreaView>}
        </View>
      </SafeAreaProvider>
    </Modal>
  )
}
