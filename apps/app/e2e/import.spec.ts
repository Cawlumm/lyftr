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

  await expect(page.getByText('2 workouts, 5 sets')).toBeVisible()
  const importBtn = primary(page, 'Import 2 workouts')
  // The file names no unit and one exercise is unknown: neither is guessed for the person.
  await expect(importBtn).toBeDisabled()
  await expect(page.getByText('Needs a choice (1)')).toBeVisible()
  await expect(page.getByText('Matched (1)')).toBeVisible()
  expect(await noHorizontalScroll(page)).toBe(true)

  await page.getByRole('radio', { name: 'kg', exact: true }).click()
  await expect(importBtn).toBeDisabled()

  await page.getByRole('button', { name: new RegExp(LIFT) }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Create as a new exercise' }).click()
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

  await expect(page.getByText('2 workouts imported')).toBeVisible()
  await expect(page.getByText('1 new exercise created')).toBeVisible()
  expect(await noHorizontalScroll(page)).toBe(true)

  await primary(page, 'View workouts').click()
  await expect(page).toHaveURL(/\/workouts$/)
  await expect(page.getByRole('link', { name: new RegExp(`Import Day A ${TAG}`) }).locator('visible=true').first()).toBeVisible()
  await expect(page.getByRole('link', { name: new RegExp(`Import Day B ${TAG}`) }).locator('visible=true').first()).toBeVisible()

  await pickFile(page)
  await expect(page.getByText('2 are already in Lyftr and will be skipped')).toBeVisible()
  await expect(page.getByText('Nothing new in this file')).toBeVisible()
  await expect(primary(page, /^Import 0 workouts$/)).toBeDisabled()
})
