// The build switch, for a test of the phone way. Import it before anything that imports lib/lyftr,
// which reads the variable once.
process.env.EXPO_PUBLIC_PHONE = '1'
