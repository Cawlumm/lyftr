# Server choice

**The rule: the hosted service is a name, never an address; a server URL is shown and stored only for a server the user runs.**

A build may carry one hosted address (`EXPO_PUBLIC_CLOUD_SERVER_URL`). It is unset on every build until the hosted service exists, and web never has one (its own origin is its server); with none, the app is today's: a "Server settings" row and nothing else.

- **`apps/app/src/lib/lyftr.ts`** reads the variable once (app code, so Expo inlines it), through `cloudServerUrl()` (https or loopback only, anything else is "none"), and gives the result as `defaultServerUrl` to both `createServerStore` and `createClient`. Those two must get the same value or the store and the client name different backends.
- **`packages/shared/src/stores/server.ts`**: `serverUrl` is always the effective URL, so its readers (outbox identity, `/info`, images) never change. Only a user's own URL is ever stored; a stored URL is never replaced. `ownServerUrl(s)` is what a URL field or host label shows, `needsOwnServerUrl(s)` is "Self-hosted chosen, nothing saved yet". No screen compares `serverUrl` to the default itself.
- **`components/auth/ServerChoice.tsx`** is the control on sign-in and sign-up (two `IconTileGroup` radios, then the existing `ServerRow` under Self-hosted). **While `needsOwnServerUrl`, a screen renders no credential field**: a password typed under "Self-hosted" must have nowhere to go but that server.
- **`components/settings/ServerSection.tsx`** shows the same choice. Crossing between hosted and self-hosted there signs out first (after a `ConfirmSheet`): one operator's session token is never sent to another's server. A blank URL is refused while a hosted address is offered, for the same reason.
- **`lib/useServerUrlForm.ts`** is the one copy of "save the URL, then probe it" (warn-but-save, #79).
