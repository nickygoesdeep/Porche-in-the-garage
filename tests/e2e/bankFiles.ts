import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { addDays } from '../../core/src/dates.js'
import { today } from './world.js'

type Format = 'MDY' | 'DMY' | 'YMD'

/** An invented bank file. `{3}` in it stands for the day three days ago, so the files never grow old. */
export function bankFile(name: string, format: Format = 'MDY'): string {
  return readFileSync(`tests/fixtures/import/${name}.csv`, 'utf8').replace(/\{(\d+)\}/g, (_, days) => {
    const [y, m, d] = addDays(today, -Number(days)).split('-') as [string, string, string]
    return { MDY: `${m}/${d}/${y}`, DMY: `${d}/${m}/${y}`, YMD: `${y}-${m}-${d}` }[format]
  })
}

/** Thousands of rows from many merchants, a few a day, all within the time the accounts have been open. */
export const longFile = (rows: number): string =>
  ['Date,Description,Amount', ...Array.from({ length: rows }, (_, i) => `${addDays(today, -(i % 55) - 1)},SHOP NUMBER ${i % 180},-${1 + (i % 90)}.${10 + (i % 90)}`)].join('\n')

export async function openImport(page: Page) {
  await page.getByRole('navigation').getByRole('link', { name: 'Activity' }).click()
  await page.getByRole('main').getByRole('link', { name: 'Import a bank file' }).click()
}

export const chooseFile = (page: Page, text: string | Buffer, name = 'bank.csv') =>
  page.getByLabel('Bank file (CSV)').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
