# Web (react-native-web)

The web is the Expo app's `--platform web` export, not a separate app. Platform splits are `.web.tsx` / `.native.tsx` beside the shared file. Dev (`npx expo start --web`, :8081) calls the backend on :3000 directly; the backend allows all origins while `ENV=development`. Production and e2e use the nginx stack, which proxies `/api`.

Single points of truth:
- `apps/app/src/theme/breakpoints.json` — read by `tailwind.config.js` and `useBreakpoint`.
- `apps/app/src/theme/motion.ts` + `useMotion` — durations, easing, reduced motion.
- `apps/app/src/theme/lyftrMotion.ts` — every tuning number of the Lyftr barbell, onboarding's step changes, ticking a set and the mascot's walk. `components/ui/lyftrBar/` draws the bar (it moves nothing itself); `onboarding/useBarMoves.ts` moves it there and `workouts/setMotion.tsx` moves the small one that sets load, which `workouts/MascotLift.tsx` then drops into the mascot's hands. A worklet never names a captured value in a default parameter, and calls only worklets: both work on the web and throw on a phone's UI thread, where nothing catches it (`lib/worklets.guard.test.ts`).
- `apps/app/src/components/ui/icons.ts` + `Icon.tsx` — per-icon registry; no lucide barrel imports.
- `apps/app/src/components/ui/interaction.ts` — `WEB_BUTTON`, `interactive`, `currentStep`, `touchTarget`/`touchPad`: every control's own box is at least 44x44 (react-native-web ignores `hitSlop`); `e2e/touch-targets.spec.ts` holds it.
- `apps/app/src/components/ui/link.ts` — `linkProps`: a real `<a>` on web.
- `apps/app/nginx.security-headers.conf` — CSP and the other response headers, included by the server block **and every location that sets its own `add_header`** (nginx drops inherited ones there); shared by `nginx.conf.template` and `fly/nginx.fly.conf`. HSTS is Fly-only (`fly/nginx.hsts.conf`). A new inline script or a new external origin needs a matching change here; check the browser console for CSP errors.
- `apps/app/src/lib/legacyRoutes.ts` — generates `apps/app/nginx.legacy-redirects.conf`; regenerate with `UPDATE_NGINX_REDIRECTS=1 npx jest src/lib/legacyRedirects` in `apps/app/`.
- Theme on web: `localStorage.setItem('theme', 'light|dark')` + `document.documentElement.classList`.
- Web quality checklist: `docs/TESTING.md`.

**Later:** splitting the shared core (i18n core/react, exports map, injected TZ) is deferred until a CLI/MCP client exists.
