// The native half lives in ./ios and exists only in an iOS build of our own: Expo Go, Android
// and the web have none, so every caller must take `null`.
export interface WorkoutActivityNative {
  isSupported(): boolean
  start(sessionId: string, title: string, detail: string, position: string, restEndsAtMs: number | null): Promise<boolean>
  update(title: string, detail: string, position: string, restEndsAtMs: number | null): Promise<void>
  end(): Promise<void>
}
