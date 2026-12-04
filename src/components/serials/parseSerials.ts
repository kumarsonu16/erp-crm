export interface ParsedSerial {
  serial: string
  imei?: string
}

/**
 * Scanner / paste input: one unit per line, `SERIAL, IMEI` or `SERIAL<tab>IMEI`. Lines are trimmed and
 * blank lines dropped. Normalisation (spaces, case) and duplicate checks are left to the server.
 */
export function parseSerials(text: string): ParsedSerial[] {
  const out: ParsedSerial[] = []
  for (const raw of text.split(/\r?\n/)) {
    const [serial = '', imei = ''] = raw.split(/[\t,]/).map((s) => s.trim())
    if (!serial) continue
    out.push(imei ? { serial, imei } : { serial })
  }
  return out
}
