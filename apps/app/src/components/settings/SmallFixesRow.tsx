import { useEffect } from 'react'
import { useTranslation } from '@lyftr/shared'
import { fixesOffered, readFixesWanted, setFixesWanted, useFixesWanted } from '../../lib/smallFixes'
import { SettingsRow, Toggle } from '../ui'

// Only in a build that loads fixes by itself (a store build). Everybody else has nothing to switch.
export function SmallFixesRow() {
  const { t } = useTranslation()
  const offered = fixesOffered()
  const wanted = useFixesWanted((s) => s.wanted)
  useEffect(() => { if (offered) void readFixesWanted() }, [offered])
  if (!offered || wanted === null) return null
  return (
    <SettingsRow
      label={t('settings.phone.smallFixes.label')}
      description={t('settings.phone.smallFixes.description')}
      divider
      right={<Toggle value={wanted} onValueChange={(on) => { void setFixesWanted(on).catch(() => {}) }} accessibilityLabel={t('settings.phone.smallFixes.label')} />}
    />
  )
}
