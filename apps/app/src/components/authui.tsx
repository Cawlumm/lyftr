import { ReactNode, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TextInputProps,
  Pressable,
  Animated,
  Platform,
} from 'react-native'
import { DURATION } from '../theme/motion'
import { useMotion } from '../lib/useMotion'
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, interpolateColor } from 'react-native-reanimated'
import { AlertCircle, ArrowRight, KeyRound, Mail, Lock, Eye, EyeOff, Play } from './ui/icons'
import { Button } from './ui/Button'
import { useTheme } from '../theme/useTheme'
import { Link, type Href } from 'expo-router'
import { FIELD_FOCUS_RING, NO_INPUT_OUTLINE, PRESS, WEB_REQUIRED, touchPad, touchTarget } from './ui/interaction'
import { useTranslation } from '@lyftr/shared'

const FONT = {
  label: 'PlusJakartaSans_800ExtraBold',
  body: 'PlusJakartaSans_600SemiBold',
  btn: 'PlusJakartaSans_800ExtraBold',
}

// Dark/light labelled input with a leading icon (+ optional password eye).
export function IconInput({
  label,
  icon,
  password,
  ...rest
}: TextInputProps & { label: string; icon: 'mail' | 'lock' | 'key'; password?: boolean }) {
  const { colors, brand } = useTheme()
  const { duration } = useMotion()
  const { t } = useTranslation()
  const [hide, setHide] = useState(!!password)
  // Focus styling via Reanimated (UI thread) instead of React state. On the New
  // Architecture (Fabric), a React re-render fired from a TextInput's own onFocus
  // immediately blurs the input — the keyboard flashes up then dismisses. Driving the
  // border/glow off a shared value means focusing causes NO re-render, so it sticks.
  const focus = useSharedValue(0)
  const boxStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(focus.value, [0, 1], [colors.border, brand.cyan]),
  }))
  const eye = touchTarget(19, 19)
  const Icon = icon === 'mail' ? Mail : icon === 'key' ? KeyRound : Lock
  return (
    <View style={{ marginTop: 19 }}>
      <Text style={{ fontFamily: FONT.label, fontSize: 11, letterSpacing: 1.4, color: colors.txMuted, marginBottom: 8 }}>
        {label.toUpperCase()}
      </Text>
      <View className={FIELD_FOCUS_RING} style={{ borderRadius: 12 }}>
      <Reanimated.View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 11,
            height: 55,
            paddingHorizontal: 16,
            borderRadius: 12,
            backgroundColor: colors.overlay,
            borderWidth: 1.5,
          },
          boxStyle,
        ]}
      >
        <Icon size={17} color={colors.txMuted} strokeWidth={2} />
        <TextInput
          style={[{ flex: 1, fontFamily: FONT.body, fontSize: 15, color: colors.txPrimary }, NO_INPUT_OUTLINE]}
          placeholderTextColor={colors.txMuted}
          secureTextEntry={hide}
          accessibilityLabel={label}
          // Sign-in and sign-up ask only for what they need: every field is required, so none
          // shows a "*" (CLAUDE.md, Form pages), but each says so to assistive tech.
          {...WEB_REQUIRED}
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => { focus.value = withTiming(1, { duration: duration(DURATION.fast) }) }}
          onBlur={() => { focus.value = withTiming(0, { duration: duration(DURATION.fast) }) }}
          {...rest}
        />
        {password ? (
          <Pressable
            onPress={() => setHide((h) => !h)}
            accessibilityRole="button"
            accessibilityLabel={hide ? t('auth.field.showPassword') : t('auth.field.hidePassword')}
            className={`${eye.outer} ${PRESS.control}`}
            style={eye.style}
          >
            <View className={eye.inner}>
              {hide ? <Eye size={19} color={colors.txMuted} strokeWidth={2} /> : <EyeOff size={19} color={colors.txMuted} strokeWidth={2} />}
            </View>
          </Pressable>
        ) : null}
      </Reanimated.View>
      </View>
    </View>
  )
}

// Boxed error alert — mirror of the web's `.alert-error` (soft error-tinted bg, error
// border, AlertCircle icon). Text is errorSoft on dark but the stronger error red on
// light, where errorSoft doesn't have enough contrast. Fades/slides in on appearance.
export function AuthError({ message }: { message: string }) {
  const { isDark, brand } = useTheme()
  const { base } = useMotion()
  const anim = useRef(new Animated.Value(0)).current
  useEffect(() => {
    anim.setValue(0)
    Animated.timing(anim, {
      toValue: 1,
      duration: base,
      useNativeDriver: Platform.OS !== 'web',
    }).start()
  }, [message, anim, base])
  const tint = isDark ? brand.errorSoft : brand.error
  return (
    <Animated.View
      accessibilityRole="alert"
      style={{
        marginTop: 16,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        padding: 14,
        borderRadius: 12,
        backgroundColor: isDark ? 'rgba(239,68,68,0.12)' : 'rgba(239,68,68,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(239,68,68,0.3)',
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) }],
      }}
    >
      <AlertCircle size={16} color={tint} strokeWidth={2.2} style={{ marginTop: 1.5 }} />
      <Text style={{ flex: 1, fontFamily: FONT.body, fontSize: 13, lineHeight: 19, color: tint }}>
        {message}
      </Text>
    </Animated.View>
  )
}

export function GradientButton({ title, onPress, loading, disabled }: { title: string; onPress?: () => void; loading?: boolean; disabled?: boolean }) {
  return (
    <View style={{ marginTop: 26 }}>
      <Button size="pill" title={title} onPress={onPress} loading={loading} disabled={disabled} loadingTitle={title} trailingIcon={ArrowRight} />
    </View>
  )
}

export function SecondaryButton({ title, onPress, disabled }: { title: string; hint?: string; onPress?: () => void; disabled?: boolean }) {
  return <Button variant="secondary" title={title} icon={Play} onPress={onPress} disabled={disabled} />
}

export function AuthDivider() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginVertical: 22 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
      <Text style={{ fontFamily: FONT.label, fontSize: 11, letterSpacing: 1.8, color: colors.txMuted }}>{t('auth.divider.or')}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
    </View>
  )
}

// A text link in the auth footers: a pressable box padded out to the touch minimum, so the
// words keep their place and the tap does not have to land on them.
export function AuthLink({ href, children }: { href: Href; children: string }) {
  const { accent } = useTheme()
  return (
    <Link href={href} asChild>
      <Pressable className={PRESS.control} style={{ ...touchPad(44, 18), minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ color: accent, fontFamily: FONT.btn, fontSize: 14 }}>{children}</Text>
      </Pressable>
    </Link>
  )
}

export function Footer({ children }: { children: ReactNode }) {
  return (
    <View style={{ marginTop: 28, paddingBottom: 16, alignItems: 'center' }}>
      {children}
    </View>
  )
}
