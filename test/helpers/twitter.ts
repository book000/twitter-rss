import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const repositoryPath = (file: string) =>
  path.resolve(import.meta.dirname, '../..', file)

export const fixture = (name: string) =>
  fs.readFileSync(repositoryPath(`test/fixtures/${name}.json`), 'utf8')

/** Temporary working directory laid out the way the application expects. */
export function createWorkspace(searches: Record<string, string>): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'twitter-rss-'))
  fs.mkdirSync(path.join(directory, 'data'))
  fs.mkdirSync(path.join(directory, 'output'))
  fs.writeFileSync(
    path.join(directory, 'data/searches.json'),
    JSON.stringify(searches),
  )
  fs.copyFileSync(
    repositoryPath('template.html'),
    path.join(directory, 'template.html'),
  )
  return directory
}

export function writeCookies(directory: string, savedAt = Date.now()): void {
  fs.writeFileSync(
    path.join(directory, 'data/twitter-cookies.json'),
    JSON.stringify({ auth_token: 'dummy-token', ct0: 'dummy-ct0', savedAt }),
  )
}

export interface SearchResponse {
  status?: number
  body?: string
  networkError?: boolean
}

/**
 * HTTP boundary stub for twitter-openapi-typescript: serves the library's GitHub-hosted
 * configuration and the search endpoint, and rejects every other URL.
 */
export function createFetchStub(
  respond: (rawQuery: string) => SearchResponse,
  queries: string[] = [],
  cookies: string[] = [],
): typeof fetch {
  const json = (value: unknown) => Response.json(value)
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.pathname.endsWith('/header.json')) {
      return Promise.resolve(json({ chrome: {}, 'chrome-fetch': {} }))
    }
    if (url.pathname.endsWith('/placeholder.json')) {
      return Promise.resolve(
        json({
          SearchTimeline: {
            '@method': 'GET',
            '@path': '/i/api/graphql/test/SearchTimeline',
            queryId: 'test',
            variables: {},
            features: {},
          },
        }),
      )
    }
    if (url.pathname.endsWith('/pair.json')) {
      return Promise.resolve(
        json([{ animationKey: 'key', verification: 'dmVyaWZpY2F0aW9u' }]),
      )
    }
    if (url.pathname.endsWith('/SearchTimeline')) {
      const variables = JSON.parse(
        url.searchParams.get('variables') ?? '{}',
      ) as { rawQuery: string }
      queries.push(variables.rawQuery)
      cookies.push(new Headers(init?.headers).get('cookie') ?? '')
      const {
        status = 200,
        body = '',
        networkError,
      } = respond(variables.rawQuery)
      if (networkError) return Promise.reject(new TypeError('fetch failed'))
      return Promise.resolve(
        new Response(body, {
          status,
          headers: { 'content-type': 'application/json' },
        }),
      )
    }
    return Promise.reject(new Error(`Unstubbed request: ${url.href}`))
  }
}
