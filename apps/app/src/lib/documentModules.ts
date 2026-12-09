// The native document picker, imported on demand so the web bundle's entry chunk does not carry
// it. On its own so tests can stand in for it (jest cannot run a dynamic import).
export const loadDocumentPicker = () => import('expo-document-picker')
