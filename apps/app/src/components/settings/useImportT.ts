import { useTranslation } from '@lyftr/shared'

export type LooseT = (key: string, options?: Record<string, unknown>) => string

// The typed `t` only takes the catalog's literal keys. The import's shared helpers (warningLine,
// importErrorMessage, blockerKey) name keys at run time, so they take, and this returns, a `t`
// that takes a string.
export function useImportT(): LooseT {
  const { t } = useTranslation()
  return t as unknown as LooseT
}
