import { useState } from 'react'

/** What a sheet shows: the value while it is open and as it goes, and a new key for each opening. */
export function useKept<T>(value: T | null): [T | null, number] {
  const [last, setLast] = useState({ value, kept: value, opening: 0 })
  if (value !== last.value) {
    setLast({ value, kept: value ?? last.kept, opening: last.value === null ? last.opening + 1 : last.opening })
  }
  return [value ?? last.kept, last.opening]
}
