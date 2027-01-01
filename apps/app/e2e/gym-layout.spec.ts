import type { Locator, Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { test, expect } from './fixtures'
import { API_BASE } from './config'
import { WIDTH_GROUPS, noHorizontalScroll, sweepWidths } from './widths'
import { swipeExercise } from './swipe'

// Gym mode on web (C30). The overlay is a modal dialog named "Workout" over the whole app:
// focus stays inside it, Escape minimizes it, and from lg it is a centred panel instead of a
// phone screen across a desktop. Browser Back leaves it exactly as Minimize does: the session
// lives in the store, and the bar's plate resumes it. Native keeps the in-screen overlay.
const SESSION = 'E2E Gym Layout'

let exerciseId: number

test.beforeAll(async ({ request, workerAuth }) => {
  const res = await request.get(`${API_BASE}/exercises?limit=1`, { headers: { Authorization: `Bearer ${workerAuth.token}` } })
  exerciseId = (await res.json()).data[0].id
})

const set = (n: number) => ({ set_number: n, target_reps: 5, target_weight: 100, actual_reps: 0, actual_weight: 0, completed: false })

const NAMES = ['Bench Press', 'Barbell Row', 'Overhead Press']

// The same keys the app persists to (AsyncStorage on web is localStorage). An init script runs
// on every full load, so a test navigates inside the app after its one goto, unless it seeds
// with `once`, which leaves what the app stored for a reload to read back.
function seed(page: Page, { rest = false, count = 1, names = [] as string[], once = false, groups = [] as (number | null)[] } = {}) {
  const session = {
    name: SESSION,
    started_at: new Date().toISOString(),
    exercises: Array.from({ length: names.length || count }, (_, i) => ({
      exercise_id: exerciseId,
      exercise: { id: exerciseId, name: names[i] ?? 'Bench Press', muscle_group: 'chest', equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
      notes: '',
      rest_seconds: 15,
      superset_group: groups[i] ?? null,
      sets: [set(1), set(2)],
    })),
  }
  return page.addInitScript(({ s, rest, once }) => {
    if (once && localStorage.getItem('lyftr_active_session')) return
    localStorage.setItem('lyftr_active_session', JSON.stringify(s))
    // A session saved on the overview that is gone: it opens on the plate.
    localStorage.setItem('lyftr_gym_ui', JSON.stringify({ phase: 'overview', exIdx: 0, setIdx: 0 }))
    localStorage.setItem('lyftr_workout_layout', 'gym')
    localStorage.setItem('lyftr_rest_enabled', String(rest))
  }, { s: session, rest, once })
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Workout' })
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
// The way back to the running workout: the plate beside the bar, the sidebar's line or Home's button.
const pill = (page: Page) => page.getByRole('button', { name: new RegExp(`^Back to ${SESSION}, `) }).locator('visible=true')
const box = async (l: Locator) => (await l.boundingBox())!
const isFocused = (l: Locator) => l.evaluate(el => el === document.activeElement)
const storedSession = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('lyftr_active_session') ?? 'null'))
const SHEET_DIALOG = '[role="dialog"][aria-labelledby]'
const heading = (page: Page) => dialog(page).getByTestId('gym-exercise-switcher')
const exercisesSheet = (page: Page) => page.getByRole('dialog', { name: 'Exercises' })
// The one button that logs a set; its words name the set, its label adds the numbers.
const logButton = (scope: Page | Locator) => scope.getByTestId('gym-main-button')
const storedNames = async (page: Page) => (await storedSession(page)).exercises.map((e: { exercise: { name: string } }) => e.exercise.name)

// The top row holds Minimize, the clock and Finish; under it, at the right of the exercise's name, How
// to and the menu. None over another, all inside the panel, every control a 44px target.
async function barFits(page: Page, labels: { minimize: string; more: string; finish: string; howTo: string }) {
  // By what it holds, not its name: the name is in the page's language.
  const gym = page.getByRole('dialog').filter({ has: page.getByTestId('gym-clock') })
  const panel = await box(page.getByTestId('gym-panel'))
  const rows = [
    [await box(button(gym, labels.minimize)), await box(gym.getByTestId('gym-clock')), await box(button(gym, labels.finish))],
    [await box(gym.getByTestId('gym-exercise-switcher')), await box(button(gym, labels.howTo)), await box(button(gym, labels.more))],
  ]
  for (const [r, row] of rows.entries()) {
    for (let i = 0; i < row.length; i++) {
      if (r !== 0 || i !== 1) expect(row[i].height, `row ${r} control ${i} height`).toBeGreaterThanOrEqual(44)
      expect(row[i].x).toBeGreaterThanOrEqual(panel.x)
      expect(row[i].x + row[i].width).toBeLessThanOrEqual(panel.x + panel.width)
      if (i > 0) expect(row[i].x, `row ${r} control ${i} overlaps the one before`).toBeGreaterThanOrEqual(row[i - 1].x + row[i - 1].width)
    }
  }
  expect(rows[0][2].width, 'Finish width').toBeGreaterThanOrEqual(44)
}

// The one row at the foot: Undo, the main button, the list. Nothing under it, and Undo and the list
// keep their places whatever the button says.
async function footFits(page: Page) {
  const foot = page.getByTestId('gym-foot')
  const row = [await box(foot.getByTestId('gym-undo')), await box(foot.getByTestId('gym-main-button')), await box(foot.getByTestId('gym-view'))]
  const panel = await box(page.getByTestId('gym-panel'))
  for (const b of row) {
    expect(b.height).toBeGreaterThanOrEqual(44)
    expect(b.width).toBeGreaterThanOrEqual(44)
    expect(b.x).toBeGreaterThanOrEqual(panel.x)
    expect(b.x + b.width).toBeLessThanOrEqual(panel.x + panel.width)
    expect(panel.y + panel.height - (b.y + b.height), 'room under the row').toBeLessThanOrEqual(16)
  }
}

async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    if (await isFocused(target)) return
  }
  throw new Error('Tab never reached the target')
}

// NumberField selects its text on focus, and react-native-web does that in a setTimeout(0)
// (Safari needs it). A person cannot type inside that tick; Playwright can, and the select would
// then swallow the first digit. So a field is typed into after the tick, as a person would.
const settle = (page: Page) => page.evaluate(() => new Promise(r => setTimeout(r, 0)))

async function openGym(page: Page, width: number, height = 800) {
  await page.setViewportSize({ width, height })
  await page.goto('/workouts/active')
  await expect(dialog(page)).toBeVisible()
  await expect(logButton(dialog(page))).toBeVisible()
}

// The button takes two taps this close together as one.
const notADoubleTap = (page: Page) => page.waitForTimeout(400)

// Design rule 1: the button that logs a set never moves; resting, editing and the end included.
test('the main button stays where it is through an exercise @mobile', async ({ page }) => {
  await seed(page, { names: NAMES, rest: true })
  await openGym(page, 390, 844)
  const main = logButton(dialog(page))
  const places = [await box(main)]
  await main.click()
  places.push(await box(main))
  // The rest is over with first, then the set is logged.
  for (const says of ['Start set 2', 'Set 2 done']) {
    await notADoubleTap(page)
    await expect(main).toHaveText(says)
    await main.click()
    places.push(await box(main))
  }
  // The exercise is done: its plates closed up, and open again at a tap.
  await dialog(page).getByTestId('gym-bar-closed').click()
  await dialog(page).getByRole('button', { name: /^Set 1, done/ }).click()
  places.push(await box(main))
  expect(new Set(places.map((b) => `${b.x} ${b.y} ${b.width} ${b.height}`)).size).toBe(1)
})

for (const widths of WIDTH_GROUPS) {
  test(`gym mode does not scroll horizontally at ${widths.join('/')}px`, async ({ page }, testInfo) => {
    const shoot = [390, 768, 1280, 1920]
    await seed(page)
    await openGym(page, widths[0])
    await sweepWidths(page, testInfo, 'sets', widths, { shoot, height: 800 })
  })
}

test('the overlay is a modal dialog and focus never leaves it in 25 Tabs', async ({ page }) => {
  await seed(page)
  await openGym(page, 800)
  await expect(dialog(page)).toHaveAttribute('aria-modal', 'true')
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab')
    const inside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))
    expect(inside, `Tab #${i + 1} left the dialog`).toBe(true)
  }
})

test('at 1280 gym mode fills the page beside the side column, with the list beside the plate', async ({ page }) => {
  await seed(page)
  await openGym(page, 1280)
  const panel = await box(page.getByTestId('gym-panel'))
  const nav = await box(page.getByRole('navigation', { name: 'Primary' }))
  expect(panel.x).toBeGreaterThanOrEqual(nav.x + nav.width)
  expect(panel.x + panel.width).toBeLessThanOrEqual(1280)
  await expect(dialog(page)).not.toHaveAttribute('aria-modal', 'true')
  await expect(dialog(page).getByTestId('gym-set-plate')).toBeVisible()
  await expect(dialog(page).getByTestId('gym-set-list')).toBeVisible()
})

test('at 390 gym mode fills the screen @mobile', async ({ page }) => {
  await seed(page)
  await openGym(page, 390, 844)
  const panel = await box(page.getByTestId('gym-panel'))
  expect(panel.x).toBe(0)
  expect(panel.width).toBe(390)
  expect(panel.height).toBe(844)
})

const EN_BAR = { minimize: 'Minimize', more: 'More options', finish: 'Finish', howTo: 'How to' }

for (const width of [390, 1280]) {
  test(`the heading says where you are at ${width}, and the rows over it fit`, async ({ page }) => {
    await seed(page, { names: NAMES })
    await openGym(page, width, width === 390 ? 844 : 800)
      await expect(heading(page)).toHaveAccessibleName('Exercises, 1 of 3, Bench Press, chest, 0/2 sets done')
    await expect(heading(page)).toContainText('Bench Press')
    // The name is shown once, in the heading; nothing in the top row repeats it.
    // Wide, the list beside the plate names it too.
    await expect(dialog(page).getByText('Bench Press', { exact: true })).toHaveCount(width === 390 ? 1 : 2)
    await expect(button(dialog(page), 'Back')).toHaveCount(0)
    await barFits(page, EN_BAR)
  })
}

test('at 320 the top row keeps its 44px targets and the heading ellipsizes @mobile', async ({ page }) => {
  await seed(page, { names: ['Romanian Deadlift with a Long Pause at the Bottom', ...NAMES.slice(1)] })
  await openGym(page, 320, 700)
  await expect(heading(page)).toHaveAccessibleName('Exercises, 1 of 3, Romanian Deadlift with a Long Pause at the Bottom, chest, 0/2 sets done')
  await barFits(page, EN_BAR)
  await footFits(page)
  const panel = await box(page.getByTestId('gym-panel'))
  const h = await box(heading(page))
  expect(h.x + h.width).toBeLessThanOrEqual(panel.x + panel.width)
  expect(await noHorizontalScroll(page)).toBe(true)
})

test('the heading opens the exercises sheet, which jumps to the exercise picked', async ({ page }) => {
  await seed(page, { names: NAMES })
  await openGym(page, 390, 844)
  await heading(page).click()
  const sheet = exercisesSheet(page)
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('button', { name: '1. Bench Press, current exercise, 0/2 sets done' })).toHaveAttribute('aria-current', 'step')
  await expect(sheet.getByRole('button', { name: '3. Overhead Press, 0/2 sets done' })).toBeVisible()
  const { violations } = await new AxeBuilder({ page })
    // The sheet alone: the gym dialog under it keeps aria-modal while a second RN-web Modal is
    // stacked on it, which axe flags whatever the sheet (the discard confirmation too).
    .include(SHEET_DIALOG)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(['color-contrast'])
    .analyze()
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])

  await sheet.getByRole('button', { name: /^3\. Overhead Press/ }).click()
  await expect(sheet).toBeHidden()
  await expect(heading(page)).toHaveAccessibleName('Exercises, 3 of 3, Overhead Press, chest, 0/2 sets done')
})

test('Reorder is reachable from the exercise screen, and the order survives a reload', async ({ page }) => {
  await seed(page, { names: NAMES, once: true })
  await openGym(page, 390, 844)
  await heading(page).click()
  await exercisesSheet(page).getByRole('button', { name: 'Reorder exercises' }).click()
  // The same sheet, now the reorder list: named for it, with the drag rows and arrows.
  const sheet = page.getByRole('dialog', { name: 'Reorder exercises' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByTestId('reorder-body-0')).toBeVisible()
  await sheet.getByRole('button', { name: 'Move Bench Press down' }).click()
  await expect(sheet.locator('[aria-live="polite"]')).toHaveText('Bench Press moved to position 2 of 3')
  // Done goes back to the list, which follows the exercise being worked to its new place.
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(exercisesSheet(page).getByRole('button', { name: '2. Bench Press, current exercise, 0/2 sets done' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(exercisesSheet(page)).toBeHidden()
  await expect(logButton(dialog(page))).toBeVisible()
  await expect(heading(page)).toHaveAccessibleName('Exercises, 2 of 3, Bench Press, chest, 0/2 sets done')
  expect(await storedNames(page)).toEqual(['Barbell Row', 'Bench Press', 'Overhead Press'])

  await page.reload()
  await expect(dialog(page)).toBeVisible()
  await expect(heading(page)).toHaveAccessibleName('Exercises, 2 of 3, Bench Press, chest, 0/2 sets done')
  await heading(page).click()
  await exercisesSheet(page).getByRole('button', { name: 'Reorder exercises' }).click()
  const names = await page.getByRole('dialog', { name: 'Reorder exercises' }).getByRole('button', { name: /^Move .* up$/ })
    .evaluateAll(els => els.map(e => (e.getAttribute('aria-label') ?? '').replace(/^Move (.*) up$/, '$1')))
  expect(names).toEqual(['Barbell Row', 'Bench Press', 'Overhead Press'])
})

test('the sheet under the name adds an exercise', async ({ page }) => {
  await seed(page, { names: NAMES })
  await openGym(page, 390, 844)
  await heading(page).click()
  await button(exercisesSheet(page), 'Add exercise').click()
  await expect(page.getByRole('heading', { name: 'Add exercise' })).toBeVisible()
})

test('the list is one tap away and back, at the same exercise', async ({ page }) => {
  await seed(page, { names: NAMES })
  await openGym(page, 390, 844)
  await swipeExercise(page, dialog(page), 1)
  await expect(heading(page)).toHaveAccessibleName(/^Exercises, 2 of 3, Barbell Row/)
  await button(dialog(page), 'Show as a list').click()
  await expect(dialog(page).getByTestId('gym-set-list')).toBeVisible()
  // The plate stays where it is under the list, out of sight and of reach.
  await expect(dialog(page).getByTestId('gym-set-plate')).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('lyftr_workout_layout'))).toBe('list')
  await page.getByRole('button', { name: 'Show one set at a time' }).click()
  await expect(heading(page)).toHaveAccessibleName(/^Exercises, 2 of 3, Barbell Row/)
  expect(await page.evaluate(() => localStorage.getItem('lyftr_workout_layout'))).toBe('gym')
})

test('the menu holds the workout actions and discards only once confirmed; the chevron minimizes', async ({ page }) => {
  await seed(page, { names: NAMES })
  await openGym(page, 390, 844)
  const more = button(dialog(page), 'More options')
  await more.click()
  // The exercise's rows, then the workout's, then Discard apart.
  await expect(page.getByRole('menuitem')).toHaveText(['Make this set a warm-up', 'Effort (RPE)', 'Remove set', 'Swap exercise', 'Note', 'Rest length', 'Superset with…', 'Remove this exercise', 'Add exercise', 'Reorder exercises', 'Discard workout'])
  await expect(page.getByRole('menu').getByRole('separator')).toHaveCount(3)
  await page.getByRole('menuitem', { name: 'Discard workout' }).click()
  const confirm = page.getByRole('dialog').filter({ hasText: 'Discard the workout?' })
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Keep training' }).click()
  await expect(confirm).toBeHidden()
  expect((await storedSession(page))?.name).toBe(SESSION)

  await button(dialog(page), 'Minimize').click()
  await expect(dialog(page)).toBeHidden()
  await pill(page).click()
  await expect(logButton(dialog(page))).toBeVisible()

  await more.click()
  await page.getByRole('menuitem', { name: 'Discard workout' }).click()
  await confirm.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(dialog(page)).toBeHidden()
  expect(await storedSession(page)).toBeNull()
})

test('the menu opens the picker and the reorder list; the name opens the exercise list', async ({ page }) => {
  await seed(page, { names: NAMES })
  await openGym(page, 390, 844)
  const more = button(dialog(page), 'More options')

  await more.click()
  await page.getByRole('menuitem', { name: 'Add exercise' }).click()
  await expect(page.getByRole('heading', { name: 'Add exercise' })).toBeVisible()
  await page.getByRole('button', { name: 'Close exercise picker' }).click()
  await expect(page.getByRole('heading', { name: 'Add exercise' })).toBeHidden()

  await more.click()
  await page.getByRole('menuitem', { name: 'Reorder exercises' }).click()
  const reorder = page.getByRole('dialog', { name: 'Reorder exercises' })
  await expect(reorder.getByTestId('reorder-body-0')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(reorder).toBeHidden()

  await heading(page).click()
  await expect(exercisesSheet(page).getByRole('button', { name: /^1\. Bench Press, current exercise/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(exercisesSheet(page)).toBeHidden()

})

test('keyboard: Minimize, Finish, the heading, How to, the menu; Escape returns focus to what opened it', async ({ page }) => {
  await seed(page, { names: NAMES })
  // The widest that is still a dialog with the switch between plate and list.
  await openGym(page, 800)
  const minimize = button(dialog(page), 'Minimize')
  const more = button(dialog(page), 'More options')
  const finish = button(dialog(page), 'Finish')
  await tabTo(page, minimize)
  for (const next of [finish, heading(page), button(dialog(page), 'How to'), more]) {
    await page.keyboard.press('Tab')
    await expect(next).toBeFocused()
  }
  await tabTo(page, heading(page))
  await page.keyboard.press('Enter')
  await expect(exercisesSheet(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(exercisesSheet(page)).toBeHidden()
  await expect(dialog(page)).toBeVisible()
  await expect(heading(page)).toBeFocused()

  // The menu: Enter opens it on its first item, Escape closes it onto its button, and gym mode
  // stays open under both.
  await tabTo(page, more)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Make this set a warm-up' })).toBeFocused()
  await page.keyboard.press('End')
  await expect(page.getByRole('menuitem', { name: 'Discard workout' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  await expect(more).toBeFocused()
  await expect(dialog(page)).toBeVisible()

  // A sheet opened from the menu hands focus back to the menu button when it closes.
  await page.keyboard.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('menuitem', { name: 'Reorder exercises' })).toBeFocused()
  await page.keyboard.press('Enter')
  const reorder = page.getByRole('dialog', { name: 'Reorder exercises' })
  await expect(reorder).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(reorder).toBeHidden()
  await expect(more).toBeFocused()
  await expect(dialog(page)).toBeVisible()

  // A jump from the sheet hands focus to the heading.
  await tabTo(page, heading(page))
  await page.keyboard.press('Enter')
  await exercisesSheet(page).getByRole('button', { name: /^2\. Barbell Row/ }).focus()
  await page.keyboard.press('Enter')
  await expect(exercisesSheet(page)).toBeHidden()
  await expect(heading(page)).toBeFocused()
})

test('the elapsed clock counts up from the session start', async ({ page }) => {
  await seed(page)
  await openGym(page, 390, 844)
  const clock = dialog(page).getByRole('timer')
  await expect(clock).toHaveText(/^\d{2}:\d{2}$/)
  await expect(clock).toHaveAccessibleName(/^Workout time \d{2}:\d{2}$/)
  const first = await clock.textContent()
  await expect.poll(() => clock.textContent(), { timeout: 4000 }).not.toBe(first)
})

test('in Spanish at 360 the top row fits and nothing scrolls sideways @mobile', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lyftr_language', 'es'))
  await seed(page, { names: NAMES })
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/workouts/active')
  const gym = page.getByRole('dialog', { name: 'Entrenamiento' })
  await expect(logButton(gym)).toHaveText('Serie 1 hecha')
  await expect(gym.getByTestId('gym-exercise-switcher')).toHaveAccessibleName('Ejercicios, 1 de 3, Bench Press, pecho, 0/2 series completadas')
  expect(await noHorizontalScroll(page)).toBe(true)
  await barFits(page, { minimize: 'Minimizar', more: 'Más opciones', finish: 'Terminar', howTo: 'Técnica' })
  await footFits(page)
  await expect(gym.getByTestId('gym-set-of')).toHaveText('Serie 1 de 2')

  await button(gym, 'Más opciones').click()
  await expect(page.getByRole('menuitem')).toHaveText(['Pasar esta serie a calentamiento', 'Esfuerzo (RPE)', 'Quitar serie', 'Cambiar ejercicio', 'Nota', 'Descanso', 'Superserie con…', 'Quitar este ejercicio', 'Agregar ejercicio', 'Reordenar ejercicios', 'Descartar entrenamiento'])
  expect(await noHorizontalScroll(page)).toBe(true)
  await page.keyboard.press('Escape')

  await gym.getByTestId('gym-exercise-switcher').click()
  await expect(page.getByRole('dialog', { name: 'Ejercicios' })).toBeVisible()
  expect(await noHorizontalScroll(page)).toBe(true)
  const { violations } = await new AxeBuilder({ page })
    // The sheet alone: the gym dialog under it keeps aria-modal while a second RN-web Modal is
    // stacked on it, which axe flags whatever the sheet (the discard confirmation too).
    .include(SHEET_DIALOG)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(['color-contrast'])
    .analyze()
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])
})

test('Escape minimizes to the plate, which reopens the same phase', async ({ page }) => {
  await seed(page)
  await openGym(page, 1280)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
  await expect(page).toHaveURL(/\/workouts$/)
  await pill(page).click()
  await expect(dialog(page)).toBeVisible()
  await expect(logButton(dialog(page))).toBeVisible()
})

test('Escape in the discard confirmation closes only the confirmation', async ({ page }) => {
  await seed(page)
  await openGym(page, 1280)
  await button(dialog(page), 'More options').click()
  await page.getByRole('menuitem', { name: 'Discard workout' }).click()
  const confirm = page.getByRole('dialog').filter({ hasText: 'Discard the workout?' })
  await expect(confirm).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(confirm).toBeHidden()
  await expect(dialog(page)).toBeVisible()
  expect((await storedSession(page))?.name).toBe(SESSION)
})

test('notes save on Enter and revert on Escape without closing the dialog', async ({ page }) => {
  await seed(page)
  await openGym(page, 1280)
  await button(dialog(page), 'More options').click()
  await page.getByRole('menuitem', { name: 'Note' }).click()
  const notes = page.getByPlaceholder('Add a note')
  await notes.click()
  await page.keyboard.type('Slow eccentric')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedSession(page)).exercises[0].notes).toBe('Slow eccentric')
  await notes.click()
  await page.keyboard.type(', paused')
  await page.keyboard.press('Escape')
  await expect(notes).toHaveValue('Slow eccentric')
  // Only the note took that Escape. Its sheet is still up, on top, so the workout under it is not
  // the active dialog until the next one closes the sheet.
  await expect(notes).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(notes).toBeHidden()
  await expect(dialog(page)).toBeVisible()
  expect((await storedSession(page)).exercises[0].notes).toBe('Slow eccentric')
})

test('Escape closes a sheet over the plate and never the workout under it', async ({ page }) => {
  await seed(page, { names: NAMES })
  await openGym(page, 1280)
  const sheets = [
    { open: async () => { await button(dialog(page), 'More options').click(); await page.getByRole('menuitem', { name: 'Effort (RPE)' }).click() }, title: /RPE/ },
    { open: async () => { await heading(page).click() }, title: /Exercises/ },
    { open: async () => { await button(dialog(page), 'More options').click(); await page.getByRole('menuitem', { name: 'Swap exercise' }).click() }, title: /Swap Bench Press/ },
  ]
  for (const { open, title } of sheets) {
    await open()
    const over = page.getByRole('dialog').filter({ hasText: title })
    await expect(over).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(over).toBeHidden()
    await expect(dialog(page)).toBeVisible()
  }
})

for (const from of ['/workouts', '/'] as const) {
  test(`browser Back from gym mode keeps the session (opened from ${from})`, async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(from)
    // A wide Home has two ways back, its own button and the sidebar's line: this takes Home's.
    const way = from === '/' ? pill(page).and(page.getByRole('main').getByRole('button')) : pill(page)
    await way.click()
    await expect(dialog(page)).toBeVisible()
      await page.goBack()
    await expect(page).toHaveURL(from === '/' ? /\/$/ : /\/workouts$/)
    await expect(dialog(page)).toBeHidden()
    expect((await storedSession(page))?.name).toBe(SESSION)
    await way.click()
    await expect(dialog(page)).toBeVisible()
    await expect(logButton(dialog(page))).toBeVisible()
  })
}

test('keyboard only: complete a set', async ({ page }) => {
  await seed(page)
  await openGym(page, 1280)
  const reps = dialog(page).getByLabel('Reps', { exact: true })
  await tabTo(page, reps)
  await settle(page)
  await page.keyboard.type('8')
  await tabTo(page, dialog(page).getByLabel('Weight', { exact: true }))
  await settle(page)
  await page.keyboard.type('105')
  await tabTo(page, logButton(dialog(page)))
  await page.keyboard.press('Enter')
  await expect(button(dialog(page), 'Set 1, done')).toBeVisible()
  await expect(button(dialog(page), 'Set 2')).toHaveAttribute('aria-pressed', 'true')
  const done = (await storedSession(page)).exercises[0].sets[0]
  expect(done).toMatchObject({ completed: true, actual_reps: 8, actual_weight: 105 })
})

for (const width of [1280, 390] as const) {
  test(`axe: gym mode at ${width} has no structural violations`, async ({ page }) => {
    await seed(page)
    await openGym(page, width, width === 390 ? 844 : 800)
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])
  })
}

// Supersets (#227): A1 -> B1 -> A2 -> B2 is one round-robin, and rest waits for the end of a round.
test.describe('Supersets', () => {
  const GROUPED = { names: NAMES, groups: [1, 1, null] as (number | null)[] }
  const rest = (page: Page) => page.getByRole('button', { name: 'Pause rest timer' })
  const switcherName = (page: Page) => heading(page)
  const inSuperset = /Superset A, exercise 1 of 2/
  const groupsOf = async (page: Page) => (await storedSession(page)).exercises.map((e: { superset_group: number | null }) => e.superset_group)

  test('logging moves A1 -> B1 -> A2, announces it, and rests only after B', async ({ page }) => {
    await seed(page, { ...GROUPED, rest: true })
    await openGym(page, 390, 844)
      await expect(heading(page)).toHaveAccessibleName(inSuperset)

    await expect(logButton(dialog(page))).toHaveText('Set 1 done')
    await logButton(dialog(page)).click()
    await expect(switcherName(page)).toHaveAccessibleName(/^Exercises, 2 of 3, Barbell Row, Superset A, exercise 2 of 2/)
    await expect(dialog(page).getByTestId('gym-announcement')).toContainText('Next: Barbell Row, set 1')
    await expect(rest(page)).toHaveCount(0)

    await notADoubleTap(page)
    await logButton(dialog(page)).click()
    await expect(switcherName(page)).toHaveAccessibleName(/^Exercises, 1 of 3, Bench Press, Superset A, exercise 1 of 2/)
    await expect(dialog(page).getByTestId('gym-announcement')).toContainText('Next: Bench Press, set 2')
    await expect(rest(page)).toBeVisible()
    // Rest never takes the screen: the next set is already up.
    await expect(logButton(dialog(page))).toHaveText('Start set 2')

    const stored = await storedSession(page)
    expect(stored.exercises[0].sets.map((s: { completed: boolean }) => s.completed)).toEqual([true, false])
    expect(stored.exercises[1].sets.map((s: { completed: boolean }) => s.completed)).toEqual([true, false])
  })

  test('the menu pairs through the sheet and removes from the superset again', async ({ page }) => {
    await seed(page, { names: NAMES })
    await openGym(page, 390, 844)
      const more = button(dialog(page), 'More options')

    await more.click()
    await page.getByRole('menuitem', { name: 'Superset with…' }).click()
    const sheet = page.getByRole('dialog', { name: 'Make a superset' })
    await expect(sheet).toBeVisible()
    await expect(button(sheet, 'Create superset')).toBeDisabled()
    await sheet.getByRole('radio', { name: 'Barbell Row', exact: true }).click()
    await button(sheet, 'Create superset').click()
    await expect(sheet).toBeHidden()
    await expect(heading(page)).toHaveAccessibleName(inSuperset)
    const linked = await groupsOf(page)
    expect(linked[0]).not.toBeNull()
    expect(linked[1]).toBe(linked[0])
    expect(linked[2]).toBeNull()

    await more.click()
    await page.getByRole('menuitem', { name: 'Remove from superset A' }).click()
    await expect(heading(page)).not.toHaveAccessibleName(/Superset/)
    expect(await groupsOf(page)).toEqual([null, null, null])
  })

  test('a grouped session survives a reload still linked', async ({ page }) => {
    await seed(page, { ...GROUPED, once: true })
    await openGym(page, 390, 844)
      await page.reload()
    await expect(dialog(page)).toBeVisible()
    await expect(heading(page)).toHaveAccessibleName(inSuperset)
    const groups = await groupsOf(page)
    expect(groups[0]).not.toBeNull()
    expect(groups[1]).toBe(groups[0])
    expect(groups[2]).toBeNull()
  })

  test('the exercises sheet badges members and picking one lands in the round', async ({ page }) => {
    await seed(page, GROUPED)
    await openGym(page, 390, 844)
      await heading(page).click()
    const sheet = exercisesSheet(page)
    await expect(sheet.getByRole('button', { name: /^2\. Barbell Row.*Superset A, exercise 2 of 2/ })).toBeVisible()
    await expect(sheet.getByRole('button', { name: /^3\. Overhead Press/ })).not.toHaveAccessibleName(/Superset/)
  })

  for (const width of [320, 390]) {
    test(`axe and no sideways scroll with a superset at ${width}`, async ({ page }) => {
      await seed(page, GROUPED)
      await openGym(page, width, 844)
      expect(await noHorizontalScroll(page), 'sideways scroll').toBe(true)
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])
    })
  }

  test('in Spanish at 360 the superset reads in Spanish and nothing scrolls sideways @mobile', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('lyftr_language', 'es'))
    await seed(page, GROUPED)
    await page.setViewportSize({ width: 360, height: 780 })
    await page.goto('/workouts/active')
    const gym = page.getByRole('dialog', { name: 'Entrenamiento' })
    await expect(logButton(gym)).toHaveText('Serie 1 hecha')
    await expect(gym.getByTestId('gym-exercise-switcher')).toHaveAccessibleName(/Superserie A, ejercicio 1 de 2/)
    expect(await noHorizontalScroll(page)).toBe(true)
  })
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the end of a rest is said where the clock was, with nothing moving', async ({ page }) => {
    await seed(page, { rest: true })
    await openGym(page, 1280)
    await logButton(dialog(page)).click()
    await page.getByRole('button', { name: 'Shorten rest by 15 seconds' }).click()
    await expect(dialog(page).getByTestId('gym-rest-over')).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)).toBe(0)
  })
})

test('the keep-awake warning shows inside the dialog and one dismissal clears it', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true }))
  await seed(page)
  await openGym(page, 390)
  const warning = page.getByText(/The screen may turn off during your workout/)
  await expect(dialog(page).getByText(/The screen may turn off during your workout/)).toBeVisible()
  await expect(warning).toHaveCount(1)
  await dialog(page).getByRole('button', { name: /dismiss|close/i }).click()
  await expect(warning).toHaveCount(0)
})
