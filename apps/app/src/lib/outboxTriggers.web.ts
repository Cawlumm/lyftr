// Web: the tab becoming visible again, or the browser saying it is back online.
export const isForeground = () => typeof document === 'undefined' || document.visibilityState === 'visible'

export const onForeground = (cb: () => void): (() => void) => {
  const onVisible = () => { if (document.visibilityState === 'visible') cb() }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', cb)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('online', cb)
  }
}
