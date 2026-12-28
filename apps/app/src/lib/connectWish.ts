// "Connect my own server", asked in Settings on the phone: signing out of the phone lands on Welcome,
// which then opens the ways back once.
let wished = false

export const wishToConnect = () => { wished = true }

export function takeConnectWish(): boolean {
  const was = wished
  wished = false
  return was
}
