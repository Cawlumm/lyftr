// The web has no data of its own (phone/index.web.ts), so none of this goes into its bundle.
export function PhoneEntry(_: { onServer: () => void }) {
  return null
}
