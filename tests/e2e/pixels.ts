import type { Page } from '@playwright/test'

/** The most that any channel of any pixel differs between two screenshots, of 255. The page's own canvas reads them. */
export const difference = (page: Page, one: Buffer, other: Buffer): Promise<number> =>
  page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (text) => {
          const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
          canvas.drawImage(bitmap, 0, 0)
          return canvas.getImageData(0, 0, bitmap.width, bitmap.height)
        }),
      )
      if (a!.width !== b!.width || a!.height !== b!.height) throw new Error('the pictures differ in size')
      return a!.data.reduce((most, value, i) => Math.max(most, Math.abs(value - b!.data[i]!)), 0)
    },
    [one.toString('base64'), other.toString('base64')],
  )
