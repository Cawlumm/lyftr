// The Jest half of the shared cases; backend/stores/shared_cases_test.go is the Go half, and both
// read the .json files here. One file a rule, named after it.

export type CaseFile<I, A> = { rule: string; cases: { name: string; input: I; answer: A }[] }

// Numbers may differ by no more than the last bits of a float, so a rule that hands back the wrong
// one of two nearly equal weights still fails. Order, keys and everything else may not differ.
const TOLERANCE = 1e-9

/** Where the two differ, or null. */
export function difference(got: unknown, want: unknown, path = 'answer'): string | null {
  if (typeof want === 'number' && typeof got === 'number') {
    return Math.abs(got - want) <= TOLERANCE ? null : `${path}: ${got}, want ${want}`
  }
  if (want === null || got === null || typeof want !== 'object' || typeof got !== 'object') {
    return got === want ? null : `${path}: ${JSON.stringify(got)}, want ${JSON.stringify(want)}`
  }
  if (Array.isArray(want) !== Array.isArray(got)) return `${path}: one is a list, the other is not`
  const a = got as Record<string, unknown>
  const b = want as Record<string, unknown>
  // A key holding undefined is a key JSON would not have written.
  const keys = new Set([...Object.keys(a).filter((k) => a[k] !== undefined), ...Object.keys(b)])
  for (const key of keys) {
    const found = difference(a[key], b[key], `${path}.${key}`)
    if (found) return found
  }
  return null
}

/** A rule that writes into what it is handed throws, where it would only have passed by luck. */
export function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(freeze)
    Object.freeze(value)
  }
  return value
}

export function runCases<I, A>(file: CaseFile<I, A>, rule: (input: I) => A): void {
  describe(`shared cases: ${file.rule}`, () => {
    it('has cases', () => expect(file.cases.length).toBeGreaterThan(0))
    it.each(file.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
      expect(difference(rule(freeze(c.input)), c.answer)).toBeNull()
    })
  })
}
