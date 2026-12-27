/** Hands the person a file made on this device. Nothing is sent anywhere. */
export function download(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // Some browsers read it a moment after the press.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
