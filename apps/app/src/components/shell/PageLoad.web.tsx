import { Component, useEffect, type ReactNode } from 'react'
import { useTranslation } from '@lyftr/shared'
import { ErrorState } from '../ui/ErrorState'
import { Screen } from '../ui/Screen'

// How Expo and the browsers say that a page's file did not come.
const NOT_FETCHED = /loading module .* failed|dynamically imported module|importing a module script failed/i

const again = () => window.location.reload()
// With no network a reload would lose the app for the browser's own error page.
const retry = () => { if (navigator.onLine) again() }

function NotLoaded() {
  const { t } = useTranslation()
  // React keeps the failure for good, so only a reload asks for the file again.
  useEffect(() => {
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [])
  return (
    <Screen>
      <ErrorState size="page" title={t('errors.page.title')} message={t('errors.page.body')} onRetry={retry} />
    </Screen>
  )
}

/** On the web each page's code is fetched when it is first opened. Without a network it is not, and that
 *  took the whole app away: a black window. Any other error goes on as before. */
export class PageLoad extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown }
  static getDerivedStateFromError(error: unknown) { return { error } }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (!NOT_FETCHED.test(String((error as Error)?.message ?? error))) throw error
    return <NotLoaded />
  }
}
