import initCycleTLS, { CycleTLSClient } from 'cycletls'
import { Headers } from 'headers-polyfill'

interface HeadersLike {
  entries?: () => IterableIterator<[string, string]>
  [Symbol.iterator]?: () => Iterator<[string, string]>
}

// Shared CycleTLS instance. Holding the Promise (not the resolved client) prevents concurrent initialization.
let cycleTLSInstancePromise: Promise<CycleTLSClient> | null = null

async function initCycleTLSWithProxy(): Promise<CycleTLSClient> {
  cycleTLSInstancePromise ??= initCycleTLS()
  return cycleTLSInstancePromise
}

/**
 * `fetch` replacement for twitter-scraper that sends requests through CycleTLS
 * to spoof the TLS fingerprint. Uses the proxy from the `PROXY_*` environment
 * variables when set (see README).
 *
 * @throws {Error} If `PROXY_SERVER` is not a valid URL while `PROXY_USERNAME` and `PROXY_PASSWORD` are set
 */
export async function cycleTLSFetchWithProxy(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const instance = await initCycleTLSWithProxy()
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url

  const method = (init?.method ?? 'GET').toUpperCase()

  const headers: Record<string, string> = {}
  if (init?.headers) {
    const h = init.headers as HeadersLike
    if (h.entries && typeof h.entries === 'function') {
      for (const [key, value] of h.entries()) {
        headers[key] = value
      }
    } else if (Array.isArray(init.headers)) {
      for (const [key, value] of init.headers) {
        headers[key] = value
      }
    } else if (typeof h[Symbol.iterator] === 'function') {
      for (const [key, value] of init.headers as unknown as Iterable<
        [string, string]
      >) {
        headers[key] = value
      }
    } else {
      Object.assign(headers, init.headers as Record<string, string>)
    }
  }

  const requestUserAgent = Object.entries(headers).find(
    ([key, value]) => key.toLowerCase() === 'user-agent' && value !== '',
  )?.[1]

  let body: string | undefined
  if (init?.body) {
    if (typeof init.body === 'string') {
      body = init.body
    } else if (init.body instanceof URLSearchParams) {
      body = init.body.toString()
    } else {
      body = JSON.stringify(init.body)
    }
  }

  let proxy: string | undefined
  const proxyServer = process.env.PROXY_SERVER
  if (proxyServer) {
    const normalizedProxyServer =
      proxyServer.startsWith('http://') || proxyServer.startsWith('https://')
        ? proxyServer
        : `http://${proxyServer}`

    const proxyUsername = process.env.PROXY_USERNAME
    const proxyPassword = process.env.PROXY_PASSWORD
    if (proxyUsername && proxyPassword) {
      try {
        const proxyUrl = new URL(normalizedProxyServer)
        proxyUrl.username = proxyUsername
        proxyUrl.password = proxyPassword
        proxy = proxyUrl.href
      } catch {
        throw new Error(
          'Invalid PROXY_SERVER URL. Expected format: host:port, http://host:port or https://host:port',
        )
      }
    } else {
      proxy = normalizedProxyServer
    }
  }

  // Omit `proxy` when unset: passing `proxy: undefined` may change CycleTLS behavior
  const options: Record<string, unknown> = {
    body,
    headers,
    // ja3 and userAgent intentionally come from different Chrome versions:
    // JA3 describes the TLS handshake, not the User-Agent.
    ja3: '771,4865-4866-4867-49195-49199-49196-49200-52393-52392-49171-49172-156-157-47-53,0-23-65281-10-11-35-16-5-13-18-51-45-43-27-17513,29-23-24,0',
    userAgent:
      requestUserAgent ??
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
    ...(proxy && { proxy }),
  }

  const response = await instance(
    url,
    options,
    method.toLowerCase() as
      | 'head'
      | 'get'
      | 'post'
      | 'put'
      | 'delete'
      | 'trace'
      | 'options'
      | 'connect'
      | 'patch',
  )

  const responseHeaders = new Headers()
  for (const [key, value] of Object.entries(response.headers)) {
    if (Array.isArray(value)) {
      for (const v of value) {
        responseHeaders.append(key, v)
      }
    } else if (typeof value === 'string') {
      responseHeaders.set(key, value)
    }
  }

  let responseBody: string
  if (response.data === undefined || response.data === null) {
    responseBody = ''
  } else {
    responseBody =
      typeof response.data === 'string'
        ? response.data
        : JSON.stringify(response.data)
  }

  return new Response(responseBody, {
    status: response.status,
    statusText: '',
    headers: responseHeaders,
  })
}

/** Exits the shared CycleTLS instance, if one was created. */
export async function exitCycleTLS(): Promise<void> {
  if (cycleTLSInstancePromise) {
    try {
      const instance = await cycleTLSInstancePromise
      await instance.exit()
    } catch {
      // Best-effort cleanup; the process exits right after
    }
  }
}
