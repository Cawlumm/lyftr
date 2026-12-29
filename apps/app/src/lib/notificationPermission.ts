// The phone's answers about the rest alert, kept in one place: Settings shows them and Android's
// rest alarm follows the permission. Read again when the app comes back to the front.
import { useCallback, useEffect } from 'react'
import { AppState } from 'react-native'
import { create } from 'zustand'
import type { AlertPermission } from '@lyftr/shared'

export const usePermissionStore = create<{ permission: AlertPermission | null; exact: boolean | null }>(() => ({ permission: null, exact: null }))

export const readPermission = (read: () => Promise<AlertPermission>): Promise<void> =>
  read().then((permission) => { usePermissionStore.setState({ permission }) }, () => {})

export const readExact = (read: () => Promise<boolean>): Promise<void> =>
  read().then((exact) => { usePermissionStore.setState({ exact }) }, () => {})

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
