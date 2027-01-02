// The builds that sell nothing take this in place of revenuecat.ts, which keeps the store's library out of
// their bundle: the browser, and the Android app from GitHub (store.android.ts).
export const revenueCat = (): null => null
