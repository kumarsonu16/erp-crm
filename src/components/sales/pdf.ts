/** Saves a fetched PDF blob through a temporary link; the object URL is revoked shortly after. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** "SO/26-27/00001" -> "SO-26-27-00001.pdf" */
export const pdfName = (number: string) => `${number.replaceAll('/', '-')}.pdf`
