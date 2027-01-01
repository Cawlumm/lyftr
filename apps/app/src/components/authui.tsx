import { ComponentProps, ReactNode, useEffect, useRef, useState } from 'react'
import { View, Text, Pressable, Animated, Platform } from 'react-native'
import { useMotion } from '../lib/useMotion'
import { leaveField, watchField } from './mascot/attention'
import { AlertCircle, Eye, EyeOff } from './ui/icons'
import { useTheme } from '../theme/useTheme'
import { semanticInk } from '../theme/theme'
import { Link, type Href } from 'expo-router'
import { interactive, PRESS, touchPad, touchTarget } from './ui/interaction'
import { Field } from './ui/Field'
import { useTranslation } from '@lyftr/shared'

const FONT = {
  body: 'PlusJakartaSans_600SemiBold',
  btn: 'PlusJakartaSans_800ExtraBold',
}

// The sign-in forms' field: the shared one, with an eye on a password and its own error under it.
export function AuthField({ password, label, ...rest }: ComponentProps<typeof Field> & { label: string; password?: boolean }) {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [hide, setHide] = useState(!!password)
  const eye = touchTarget(20, 20)
  // The one in the corner looks where this is typed, and shuts his eyes for a password.
  const focused = useRef(false)
  const length = useRef(String(rest.value ?? '').length)
  const watch = (hidden = hide) => { if (focused.current) watchField(length.current, !!password, !hidden) }
  useEffect(() => () => { if (focused.current) leaveField() }, [])
  return (
    <Field
      className="mt-4"
      label={label}
      secureTextEntry={hide}
      // Sign-in and sign-up ask only for what they need: every field is required, so none
      // shows a "*" (CLAUDE.md, Form pages), but each says so to assistive tech.
      required
      autoCapitalize="none"
      autoCorrect={false}
      rightSlot={password ? (
        <Pressable
          onPress={() => { setHide(!hide); watch(!hide) }}
          accessibilityRole="button"
          accessibilityLabel={hide ? t('auth.field.showPassword') : t('auth.field.hidePassword')}
          className={`${eye.outer} ${PRESS.control}`}
          style={eye.style}
        >
          <View className={eye.inner}>
            {hide ? <Eye size={20} color={colors.txMuted} strokeWidth={2} /> : <EyeOff size={20} color={colors.txMuted} strokeWidth={2} />}
          </View>
        </Pressable>
      ) : undefined}
      {...rest}
      onFocus={(e) => { focused.current = true; watch(); rest.onFocus?.(e) }}
      onBlur={(e) => { focused.current = false; leaveField(); rest.onBlur?.(e) }}
      onChangeText={(v) => { length.current = v.length; watch(); rest.onChangeText?.(v) }}
    />
  )
}

// Boxed error alert — mirror of the web's `.alert-error` (soft error-tinted bg, error
// border, AlertCircle icon). Text is the theme's error ink, which reads on
// both grounds. Fades/slides in on appearance.
export function AuthError({ message }: { message: string }) {
  const { isDark } = useTheme()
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
  const tint = semanticInk[isDark ? 'dark' : 'light'].error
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

// The same way, drawn as the main button: where it is the one thing left to do. A link, so that the
// person goes there and the app never does (see authNavigation.guard).
export function AuthPill({ href, children }: { href: Href; children: string }) {
  return (
    <Link href={href} asChild>
      <Pressable className={`min-h-14 w-full items-center justify-center rounded-full bg-cta px-5 py-2 ${PRESS.control} ${interactive('hover:bg-cta-hover')}`}>
        <Text className="text-center font-sans-bold text-[17px] text-cta-ink">{children}</Text>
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
