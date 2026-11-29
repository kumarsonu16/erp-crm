export interface FormattedError {
  message: string
  /** Field name -> message, taken from FastAPI 422 `loc` entries. */
  fields: Record<string, string>
}

/** Turns a FastAPI error body (+ HTTP status) into a user-facing message. */
export function formatApiError(error: unknown, status: number | undefined, fallback: string): FormattedError {
  if (status === 429) return { message: 'Too many attempts, try again later.', fields: {} }
  const detail = (error as { detail?: unknown } | null | undefined)?.detail
  if (typeof detail === 'string' && detail) return { message: detail, fields: {} }
  if (Array.isArray(detail) && detail.length > 0) {
    const fields: Record<string, string> = {}
    const msgs: string[] = []
    for (const d of detail as { loc?: unknown[]; msg?: string }[]) {
      const msg = d?.msg ?? 'Invalid value'
      msgs.push(msg)
      const last = d?.loc?.[d.loc.length - 1]
      if (typeof last === 'string' && d.loc && d.loc[0] === 'body' && !(last in fields)) fields[last] = msg
    }
    return { message: msgs.join('. '), fields }
  }
  return { message: fallback, fields: {} }
}
