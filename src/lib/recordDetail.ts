import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { formatApiError } from '@/lib/apiError'

/** A failed save/delete whose message is already user-facing. */
export class ActionError extends Error {}

/** A failed detail load; keeps the HTTP status so pages can tell 404/403 from other failures. */
export class LoadError extends Error {
  status: number
  constructor(status: number) {
    super('load')
    this.status = status
  }
}

/** Message for a failed detail load. `noun` is lowercase, e.g. "vendor". */
export function loadErrorMessage(error: unknown, noun: string): string {
  const status = error instanceof LoadError ? error.status : undefined
  const cap = noun.charAt(0).toUpperCase() + noun.slice(1)
  if (status === 404) return `${cap} not found`
  if (status === 403) return `You don't have access to this ${noun}`
  return `Could not load ${noun}. Refresh to try again.`
}

interface DiffOptions<K extends string> {
  keys: readonly K[]
  /** Trims/normalises a text value before comparing and sending. Default: trim. */
  normalise?: (key: K, value: string) => string
  /** Keys that are sent as null when cleared (others send the empty string). */
  nullable?: readonly K[]
  /** Custom equality for a key, on normalised values (e.g. numeric). */
  equal?: (key: K, a: string, b: string) => boolean
}

/** Only the keys whose normalised value differs from the saved one; cleared nullable keys become null. */
export function diffFields<K extends string>(
  next: Record<K, string>,
  orig: Record<K, string>,
  { keys, normalise = (_k, v) => v.trim(), nullable = [], equal = (_k, a, b) => a === b }: DiffOptions<K>,
): Partial<Record<K, string | null>> {
  const out: Partial<Record<K, string | null>> = {}
  for (const k of keys) {
    const n = normalise(k, next[k])
    if (!equal(k, n, normalise(k, orig[k]))) out[k] = nullable.includes(k) ? n || null : n
  }
  return out
}

interface ApiResult {
  error?: unknown
  response: Response
}

interface Options<Body> {
  /** Lowercase singular, e.g. "vendor". */
  noun: string
  detailKey: QueryKey
  /** Prefix keys of other cached views showing this record. */
  relatedKeys: QueryKey[]
  listPath: '/vendors' | '/inventory' | '/customers'
  doSave: (body: Body) => Promise<ApiResult>
  doDelete: () => Promise<ApiResult & { data?: { result?: string } }>
}

/** Save/delete mutations shared by the record detail pages. */
export function useRecordMutations<Body>({ noun, detailKey, relatedKeys, listPath, doSave, doDelete }: Options<Body>) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [saveError, setSaveError] = useState<string | null>(null)
  const cap = noun.charAt(0).toUpperCase() + noun.slice(1)

  const refreshRelated = (self = true) => {
    if (self) void qc.invalidateQueries({ queryKey: detailKey })
    for (const queryKey of relatedKeys) void qc.invalidateQueries({ queryKey })
  }

  const save = useMutation({
    mutationFn: async (body: Body) => {
      const { error, response } = await doSave(body)
      if (!response.ok) throw new ActionError(formatApiError(error, response.status, `Could not save the ${noun}.`).message)
    },
    onSuccess: () => {
      setSaveError(null)
      toast.success(`${cap} saved`)
      refreshRelated()
    },
    onError: (e) => setSaveError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const remove = useMutation({
    mutationFn: async () => {
      const { data, error, response } = await doDelete()
      if (!response.ok) throw new ActionError(formatApiError(error, response.status, `Could not delete the ${noun}.`).message)
      return data?.result
    },
    onSuccess: (result) => {
      toast.success(result === 'deactivated' ? `${cap} marked inactive` : `${cap} deleted`)
      // Navigate first so the detail query is not refetched for a record that may be gone.
      void navigate({ to: listPath })
      refreshRelated(false)
    },
    onError: (e) => toast.error(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  return { save, remove, saveError, clearSaveError: () => setSaveError(null) }
}
