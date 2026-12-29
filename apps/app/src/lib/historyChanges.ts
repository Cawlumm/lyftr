import { create } from 'zustand'

/** Counts the changes to the account's workouts, made here or received from another phone. For what is
 *  made from more of them than a screen has on it. */
export const useHistoryChanges = create(() => ({ count: 0 }))
export const noteHistoryChange = () => useHistoryChanges.setState((s) => ({ count: s.count + 1 }))
