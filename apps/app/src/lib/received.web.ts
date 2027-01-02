// Nothing comes from another phone on the web.
export const tellReceived = () => {}
export function useOnReceived(_read: () => unknown) {}
export const onReceived = (_tell: () => void) => () => {}
