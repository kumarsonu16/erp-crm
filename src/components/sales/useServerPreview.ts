import { useEffect, useRef, useState } from 'react'
import { formatApiError } from '@/lib/apiError'

const PREVIEW_DELAY = 300

type Reply<R> = { data?: R; error?: unknown; response: { status: number } }

/**
 * Debounced server-side preview. `body` is null while the form is incomplete (no request, no result).
 * A newer edit supersedes an older request (stale answers are dropped), and while a request is
 * outstanding `calculating` is true so callers can dim or hide figures that no longer match.
 */
export function useServerPreview<B extends object, R>(body: B | null, call: (body: B) => Promise<Reply<R>>) {
  const key = body ? JSON.stringify(body) : ''
  const callRef = useRef(call)
  useEffect(() => {
    callRef.current = call
  })
  const [result, setResult] = useState<{ preview: R | null; error: string | null; key: string } | null>(null)
  useEffect(() => {
    if (!key) return
    const parsed = JSON.parse(key) as B
    let stale = false
    const t = setTimeout(async () => {
      let next: { preview: R | null; error: string | null }
      try {
        const { data, error, response } = await callRef.current(parsed)
        next = data ? { preview: data, error: null } : { preview: null, error: formatApiError(error, response.status, 'Could not calculate totals.').message }
      } catch {
        next = { preview: null, error: 'Could not calculate totals.' }
      }
      if (!stale) setResult({ ...next, key })
    }, PREVIEW_DELAY)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [key])
  const calculating = !!key && result?.key !== key
  return {
    preview: key ? (result?.preview ?? null) : null,
    calculating,
    error: key && !calculating ? (result?.error ?? null) : null,
  }
}
