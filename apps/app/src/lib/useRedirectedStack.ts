import { useEffect } from 'react'
import { useNavigation } from 'expo-router'
import { markRedirectedStack } from './tabStacks'

/** For a page the redirect out of onboarding can open: marks its tab's stack as opened by a link. */
export function useRedirectedStack(tab: string) {
  const navigation = useNavigation()
  useEffect(() => {
    // After the stacks have reported their state to the tabs.
    const id = setTimeout(() => markRedirectedStack(navigation.getParent(), tab), 0)
    return () => clearTimeout(id)
  }, [navigation, tab])
}
