import fs from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { noHorizontalScroll } from './widths'

// A CSV imported end to end through the real UI: pick the file, answer what it cannot say (the
// weight unit, one exercise the catalog does not know), import, read the result, find the
// workouts in the list, then import the same file again and be told it is all there already.
//
// The tag and the seconds are random so a retry of this test on the same worker's account is a
// different file, not a duplicate of the last attempt's.
const TAG = Date.now().toString(36).toUpperCase()
const rand = () => String(10 + Math.floor(Math.random() * 49))
const csv = fs.readFileSync(path.join(__dirname, 'fixtures', 'import-sets.csv'), 'utf8')
  .replaceAll('{{TAG}}', TAG)
  .replaceAll('{{S1}}', rand())
  .replaceAll('{{S2}}', rand())
const LIFT = `Zz Imported Lift ${TAG}`

async function pickFile(page: Page) {
  await page.goto('/settings/data')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Import workouts \(CSV\)/ }).locator('visible=true').first().click()
  await (await chooser).setFiles({ name: 'sets.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.getByRole('heading', { level: 1, name: 'Import workouts' })).toBeVisible()
}

const primary = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).locator('visible=true').first()

test('import a CSV, create the unknown exercise, find the workouts, and a second import skips them', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await pickFile(page)

  await expect(page.getByLabel('2 Workouts', { exact: true })).toBeVisible()
  await expect(page.getByLabel('5 Sets', { exact: true })).toBeVisible()
  const importBtn = primary(page, 'Import 2 workouts')
  // The file names no unit and one exercise is unknown: neither is guessed for the person.
  await expect(importBtn).toBeDisabled()
  await expect(page.getByText('Need your choice (1)')).toBeVisible()
  await expect(page.getByText('Matched (1)')).toBeVisible()
  expect(await noHorizontalScroll(page)).toBe(true)

  await page.getByRole('radio', { name: 'kg', exact: true }).click()
  await expect(importBtn).toBeDisabled()

  // The row offers what it can inline: Create new when nothing in the catalog resembles the name,
  // else a suggestion and Other…, whose sheet holds the create option.
  const createNow = page.getByRole('button', { name: `Create new: ${LIFT}` })
  const other = page.getByRole('button', { name: `Other…: ${LIFT}` })
  await expect(createNow.or(other)).toBeVisible()
  if (await createNow.isVisible()) {
    await createNow.click()
  } else {
    await other.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Create as a new exercise' }).click()
  }
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByText(LIFT, { exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: 'Use this' }).click()
  await expect(sheet.getByText('Choose a muscle group.').first()).toBeVisible()
  await sheet.getByRole('button', { name: 'List', exact: true }).first().click()
  await sheet.getByRole('radio', { name: 'Chest', exact: true }).click()
  await sheet.getByRole('button', { name: 'Use this' }).click()

  await expect(page.getByText('Will be created (1)')).toBeVisible()
  await expect(importBtn).toBeEnabled()
  await importBtn.click()

  await expect(page.getByRole('heading', { name: '2 workouts are in Lyftr' })).toBeVisible()
  await expect(page.getByText('Workouts imported')).toBeVisible()
  await expect(page.getByText('Exercise created')).toBeVisible()
  expect(await noHorizontalScroll(page)).toBe(true)

  await primary(page, 'View workouts').click()
  await expect(page).toHaveURL(/\/workouts$/)
  await expect(page.getByRole('link', { name: new RegExp(`Import Day A ${TAG}`) }).locator('visible=true').first()).toBeVisible()
  await expect(page.getByRole('link', { name: new RegExp(`Import Day B ${TAG}`) }).locator('visible=true').first()).toBeVisible()

  await pickFile(page)
  // Nothing new: one message and a way out, not a unit question for a file that writes nothing.
  await expect(page.getByText('Nothing new in this file')).toBeVisible()
  await expect(page.getByText('All 2 workouts in it are already in Lyftr.')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'kg', exact: true })).toHaveCount(0)
  const done = primary(page, /^Done$/)
  await expect(done).toBeEnabled()
  await done.click()
  await expect(page).toHaveURL(/\/settings\/data$/)
})

// Three names the catalog only resembles (e2e/oedb-stub/catalog.json holds "Atlas Stones",
// "Atlas Stone Trainer" and "Balance Board", which the three `Zz` names below resemble; rename
// those and the suggestions here stop appearing): each row offers its best match inline, one tap takes it,
// and "Use suggestions" settles the rest together.
test('a suggestion is taken inline and Use suggestions settles the others', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const names = [`Zz Atlas Stones ${TAG}`, `Zz Balance Board ${TAG}`, `Zz Atlas Stone Trainer ${TAG}`]
  // One timestamp for every row: the three names are one workout.
  const at = `2026-04-02 18:30:${rand()}`
  const suggest = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n' +
    names.map((n) => `${at},Suggest Day ${TAG},45m,${n},1,40,12`).join('\n') + '\n'
  await page.goto('/settings/data')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Import workouts \(CSV\)/ }).locator('visible=true').first().click()
  await (await chooser).setFiles({ name: 'suggest.csv', mimeType: 'text/csv', buffer: Buffer.from(suggest) })

  await expect(page.getByText('Need your choice (3)')).toBeVisible()
  const importBtn = primary(page, 'Import 1 workout')
  await expect(importBtn).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Use suggestions (3)' })).toBeVisible()

  // The inline suggestion is the chip that is not "Other…".
  await page.getByRole('button', { name: new RegExp(`^(?!Other…).*: ${names[0]}$`) }).click()
  await expect(page.getByText('Need your choice (2)')).toBeVisible()
  await expect(page.getByText('Matched (1)')).toBeVisible()
  await expect(importBtn).toBeDisabled()

  await page.getByRole('button', { name: 'Use suggestions (2)' }).click()
  await expect(page.getByText('Matched (3)')).toBeVisible()
  await expect(page.getByText(/Need your choice/)).toHaveCount(0)
  await expect(importBtn).toBeEnabled()
  expect(await noHorizontalScroll(page)).toBe(true)
})
