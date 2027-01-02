# Onboarding and first workouts

**The rule: a question never blocks. Every step can be skipped, every answer saves behind the screen, finishing waits for no server, and however often one device retries, it makes one plan.**

## Who sees it

- **`needsOnboarding` (`packages/shared/src/stores/settings.ts`) is the only decision.** Only an explicit `onboarded_at: null` on the first successful settings read sends someone there, or the same answer kept on the phone from that read, so an app closed half way through opens back on its step with no signal. A kept null is not trusted at once (another device may have finished since): the launch waits for the read, or the two-second grace, and then uses it. Not loaded, a failed read, and a server too old to send the field all mean no: skipping it once is better than trapping someone behind it.
- The route follows from two complementary guards in `app/_layout.tsx`. Nothing calls `router.replace`; finishing flips the store (`finishOnboarding`) and the stack redirects.
- Someone who has just signed up (`justRegistered`) waits on the form until that read settles. An ordinary launch stands on a kept copy that says done at once; with none (a new phone) it waits two seconds, then opens the app.
- Only the server sets `onboarded_at`, when a save carries `onboarding_done: true`, and nothing sets it back to null.
- **Finishing is a record on the phone first** (`finishOnboarding` in the settings store): owner, every answer, the unit chosen. From then on onboarding is done for that account on that phone, the answers lie over what a read brings, and the record is sent on the outboxes' triggers until the server has it. It outlives a restart and a sign-out; deleting the account drops it. A refusal of the answers (`outboxVerdict` says `rejected`) is tried once with the unit alone, then as the done flag alone. A second device signed in before it arrives still sees onboarding, under a request id of its own, so finishing it there makes a second plan. That limit is accepted.

## Answers

- `useOnboardingFlow.ts` holds the steps, the moves and what each step sends. It knows nothing of the network. The questions' options are data, in `options.ts` and `places.ts`.
- One page per question, and a tap on an answer moves on. `OnboardingScreen` ignores a second tap for 400 ms after a page arrives, or a double tap would answer the next question too. Only the equipment list, where several can be ticked, has a button.
- The answers are data for the plan page too (`answerWords.ts`): each stands there as a button that opens its question again.
- "I have my own plan" makes an empty plan (`ownPlan.ts`) and opens it. It counts as some experience when that question was not reached, so nobody with their own plan gets a new lifter's help.
- **Skip sends no answer.** What the account already holds stays; for the plan, `ASSUMED` in `starterRequest.ts` says what a skipped question stands for, and the server assumes bodyweight only when no equipment was given.
- `useSaveOnboarding.ts` saves behind the screens. A failed save is kept and goes again with the next one; the last step shows none, because finishing keeps everything again.
- The draft on the phone (`onboardingDraft.ts`) names its account and its server, so another person on the same phone starts clean.
- Onboarding never asks the unit. `defaultWeightUnit.ts` reads it from the phone, and the first weight typed can switch it (`gym/UnitSwitch.tsx`): there the person has a plate with a unit on it in front of them.

- After the plan, on an iPhone that has not been asked, one page offers the buzz at the end of a
  rest (`RestBuzzStep`; the rule is `restAlertOfferDue`, see [Live Activity](live-activity.md)).
  It is not a step of the flow and holds nothing up: "Turn on" and "Not now" both go on to what
  was chosen on the plan.

## One plan

- One `client_id` names the plan request for the whole of onboarding, restarts included. The server answers a repeat with the plan it already made (`POST /programs/starter`).
- If the answers changed after a request that got no clear reply, `buildStarterPlan` removes the plan that request may have made before asking again. The plan page changes an answer the same way: Back and the same answer keep the plan, another answer removes the old plan and makes one anew, and a workout begun from the old one is dropped.
- Plans are rules over the local catalog, not generated text: `backend/stores/starter_templates.go`, the tables they choose from in `starter_plans.json` beside it (the phone holds a copy in `packages/shared/src/utils/starterPlans.json`). Every combination of answers has to build, with only the equipment given; `starter_templates_test.go` walks them all.
- A plan carries no weights. Nobody has said how strong they are.
- Its minutes are worked out (`planMinutes.ts`) from sets, rests and changes between exercises, and always said as "about".

## After it

- How much help the workout screens give is decided in `lifterStage` (`packages/shared/src/utils/lifterStage.ts`) and nowhere else.
- A new lifter looks at an exercise they have never done before its first set (`useLookFirst.ts`). The clock starts at the first "I'm set up", not at Start: reading is not training. Anything that shows the running time asks `useClockStart`.
- The three lines on that page are our own (`howToLines.ts`), not the catalogue's. `howToLines.test.ts` walks every plan a new lifter can get and fails on an exercise without them, so a new exercise in `starter_plans.json` needs its lines in every language.
- `AFTER_FIRST_WORKOUT` (`lib/afterFirstWorkout.ts`) lists the pages shown after Done on a first workout, in order. A page there always has a way on. One with `due` is asked while the finish page is up and left out when it says no or has not answered by Done.
- The Pro page is the last of them (`components/pro/afterFirst.tsx`), once for an account, and the only time it opens by itself. `proDue` says no to everything it does not know for sure: no shop in this build, no prices, no network, Pro on or a purchase waiting, a server of one's own, more than this one workout in the account (an older account, an import, a second phone), or a goal's own Pro page already seen in this opening of the app. Showing it is what counts, not how it is left; the mark, with the day, is kept on the phone under the account (`lib/proShown.ts`) and survives a sign-out. On that day Home shows no invitation to the goal plans, and not that their free week is over; both can come from the person's next day on. Nothing about it is sent anywhere. Before another page that asks for something joins the list, count how many a new person gets in a row.
- What Home offers next is `homeNext.ts`. Before the first workout it stands on no day until the person picks one (`lib/pickedDay.ts`, on the phone only); a picked day goes before the suggested one until they train or it has passed.
- The first workout starts before the route changes, so the redirect opens it. That stack was opened by a redirect, not by the person: see [Tabs](tabs.md).

## Motion and pictures

- Every tuning number is in `theme/lyftrMotion.ts`; see [Web](web.md).
- Pictures are fetched ahead (`preloadSteps.ts`): the first question's from the sign-up form, then this screen's and the ones after it, in order. A late one shows a tile of the same size, and no question waits for it. Only the mascot does: he jumps in once his picture is there, or after 2.5 seconds, and lifts at the finish once all of his are.
- Whenever the app opens on Welcome, the mascot makes his entrance (`auth/entrance/`). It holds nothing up: everything on the screen works from the first moment. Pictures not there in 700 ms or Reduce Motion: no entrance. Leaving: it ends where he is and he goes along. A device where it twice did not come to an end gets the quick jump (`lib/entranceGuard.ts`). Its pieces and times are generated from `assets/brand/entrance/entrance.json` by `scripts/sync-brand-art.mjs`.
- With Reduce Motion on, every step ends in the same place without the moves.
