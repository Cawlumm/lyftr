// The native half lives in ./ios and exists only in an iOS build of our own: Expo Go, Android
// and the web have none, so every caller must take `null`.
export interface WorkoutActivityNative {
  /** iOS 17 or later: the version buttons in a Live Activity need. */
  isSupported(): boolean
  /** Whether the person lets the app show Live Activities (iPhone Settings, or the first prompt). */
  activitiesEnabled(): boolean
  /** The presses not yet taken in, as a JSON array of RemoteAction (@lyftr/shared). */
  readActions(): Promise<string>
  /** Draw this ActivitySnapshot (JSON). Resolves true when a press came in meanwhile. */
  publish(snapshotJson: string, ackedSeq: number): Promise<boolean>
  end(): Promise<void>
  /** The unit the card now shown was written in, '' for none or no card. */
  shownUnit(): Promise<string>
  /** Whether the phone may alert at the end of a rest: the system's answer, if it was asked. */
  alertPermission(): Promise<'undetermined' | 'granted' | 'denied'>
  /** Puts the system's question. Resolves true for a yes. Only "Turn on" in the app calls it. */
  askAlertPermission(): Promise<boolean>
  /** 'onRemoteAction': a button was pressed while JavaScript was running. */
  addListener(event: 'onRemoteAction', listener: () => void): { remove(): void }
}
