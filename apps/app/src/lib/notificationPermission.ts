// The phone's one answer about notifications, shared by every row in Settings that needs it, so
// that they never say different things. Read again when the app comes back to the front.
import { useCallback, useEffect } from 'react'
import { AppState } from 'react-native'
import { create } from 'zustand'
import type { AlertPermission } from '@lyftr/shared'

export const usePermissionStore = create<{ permission: AlertPermission | null }>(() => ({ permission: null }))

export const readPermission = (read: () => Promise<AlertPermission>): Promise<void> =>
  read().then((permission) => { usePermissionStore.setState({ permission }) }, () => {})

/** `read` is absent where there is nothing that could notify. */
export function useNotificationPermission(read?: () => Promise<AlertPermission>): { permission: AlertPermission | null; refresh: () => void } {
  const permission = usePermissionStore((s) => s.permission)
  const refresh = useCallback(() => { if (read) void readPermission(read) }, [read])
  useEffect(() => {
    refresh()
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh() })
    return () => sub.remove()
  }, [refresh])
  return { permission, refresh }
}
