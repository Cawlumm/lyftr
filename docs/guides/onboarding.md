# Onboarding and first workouts

**The rule: a question never blocks. Every step can be skipped, every answer saves behind the screen, and however often it is retried, nobody ends up with two plans.**

## Who sees it

- **`needsOnboarding` (`packages/shared/src/stores/settings.ts`) is the only decision.** Only an explicit `onboarded_at: null` on the first successful settings read sends someone there. Not loaded, a failed read, and a server too old to send the field all mean no: skipping it once is better than trapping someone behind it.
- The route follows from two complementary guards in `app/_layout.tsx`. Nothing calls `router.replace`; finishing flips the store and the stack redirects.
- Someone who has just signed up (`justRegistered`) waits on the form until that read settles. An ordinary launch waits two seconds, then opens the app.
- Only the server sets `onboarded_at`, when a save carries `onboarding_done: true`, and nothing sets it back to null.

## Answers

- `useOnboardingFlow.ts` holds the steps, the moves and what each step sends. It knows nothing of the network. The questions' options are data, in `options.ts` and `places.ts`.
- **Skip sends no answer.** What the account already holds stays; for the plan, `ASSUMED` in `starterPlan.ts` says what a skipped question stands for, and the server assumes bodyweight only when no equipment was given.
- `useSaveOnboarding.ts` saves behind the screens. A failed save is kept and goes again with the next one.
- The draft on the phone (`onboardingDraft.ts`) names its account and its server, so another person on the same phone starts clean.
- The unit is never asked. `defaultWeightUnit.ts` reads it from the phone, and the last step can switch it.

## One plan

- One `client_id` names the plan request for the whole of onboarding, restarts included. The server answers a repeat with the plan it already made (`POST /programs/starter`).
- If the answers changed after a request that got no clear reply, `buildStarterPlan` removes the plan that request may have made before asking again. Once a plan exists there is no going back to the questions.
- Plans are rules over the local catalog, not generated text: `backend/stores/starter_templates.go`. Every combination of answers has to build, with only the equipment given; `starter_templates_test.go` walks them all.
- A plan carries no weights. Nobody has said how strong they are.

## After it

- How much help the workout screens give is decided in `lifterStage` (`packages/shared/src/utils/lifterStage.ts`) and nowhere else.
- What Home offers next is `homeNext.ts`.
- The first workout starts before the route changes, so the redirect opens it. That stack was opened by a redirect, not by the person: see [Tabs](tabs.md).

## Motion and pictures

- Every tuning number is in `theme/lyftrMotion.ts`; see [Web](web.md).
- Pictures are fetched ahead (`preloadSteps.ts`): the first question's from the sign-up form, then this screen's and the ones after it, in order. A late one shows a tile of the same size, and no question waits for it. Only the mascot does: he jumps in once his picture is there, or after 2.5 seconds, and lifts at the finish once all of his are.
- Whenever the app opens on Welcome, the mascot makes his entrance (`auth/entrance/`). It holds nothing up: everything on the screen works from the first moment. Pictures not there in 700 ms or Reduce Motion: no entrance. Leaving: it ends where he is and he goes along. A device where it twice did not come to an end gets the quick jump (`lib/entranceGuard.ts`). Its pieces and times are generated from `assets/brand/entrance/entrance.json` by `scripts/sync-brand-art.mjs`.
- With Reduce Motion on, every step ends in the same place without the moves.
