import { formatApiError } from '@/lib/apiError'

/** A failed mutation whose message is already user-facing. */
export class ActionError extends Error {}

export const SELECT_CLASS = 'h-8 rounded-md border border-input bg-card px-2 text-sm'

/** Throws an ActionError carrying the API's message when the response failed. */
export function assertOk(res: { error?: unknown; response: Response }, fallback: string) {
  if (!res.response.ok) throw new ActionError(formatApiError(res.error, res.response.status, fallback).message)
}

export const errorText = (e: unknown) => (e instanceof ActionError ? e.message : 'Something went wrong, try again.')

/** "18.00" -> "18%", "2.50" -> "2.5%". */
export const formatRate = (r: string | null | undefined) => (r == null ? '—' : `${Number(r)}%`)
