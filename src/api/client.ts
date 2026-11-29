import createClient, { type Middleware } from 'openapi-fetch'
import type { paths } from './schema'

export type ApiClient = ReturnType<typeof createClient<paths>>

export interface ApiClientOptions {
  baseUrl: string
  getToken: () => string | null
  /** Called on a 401; resolves to a fresh access token, or null if the session is gone. */
  onUnauthorized: () => Promise<string | null>
  fetch?: typeof fetch
}

const NO_RETRY = ['/auth/login', '/auth/refresh', '/auth/logout']

export function createApiClient(opts: ApiClientOptions): ApiClient {
  const baseFetch: typeof fetch = opts.fetch ?? ((...a) => globalThis.fetch(...a))
  // Concurrent 401s share a single refresh call.
  let inflight: Promise<string | null> | null = null
  const refreshOnce = () => {
    inflight ??= opts.onUnauthorized().finally(() => {
      inflight = null
    })
    return inflight
  }

  const auth: Middleware = {
    onRequest({ request }) {
      const token = opts.getToken()
      if (token) request.headers.set('Authorization', `Bearer ${token}`)
      return request
    },
  }

  // Retry lives in the fetch layer: it is the only place that can re-send a request body.
  const fetchWithRetry = async (input: Request): Promise<Response> => {
    const retryCopy = input.clone()
    const res = await baseFetch(input)
    if (res.status !== 401 || NO_RETRY.some((p) => new URL(input.url, 'http://x').pathname.endsWith(p))) {
      return res
    }
    // Another request may already have refreshed since this one was sent.
    const sent = input.headers.get('Authorization')
    const current = opts.getToken()
    const token = current && sent !== `Bearer ${current}` ? current : await refreshOnce()
    if (!token) return res
    retryCopy.headers.set('Authorization', `Bearer ${token}`)
    return baseFetch(retryCopy)
  }

  const client = createClient<paths>({
    baseUrl: opts.baseUrl,
    credentials: 'include',
    fetch: fetchWithRetry as typeof fetch,
  })
  client.use(auth)
  return client
}
