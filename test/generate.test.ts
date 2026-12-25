import { XMLParser } from 'fast-xml-parser'
import fs from 'node:fs'
import path from 'node:path'
import { TwitterOpenApi } from 'twitter-openapi-typescript'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { generateList, generateRSS } from '#app/generate'
import {
  createFetchStub,
  createWorkspace,
  fixture,
  SearchResponse,
  writeCookies,
} from './helpers/twitter'

const scraper = vi.hoisted(() => ({
  login: vi.fn(() => Promise.resolve()),
}))

vi.mock('@the-convocation/twitter-scraper', () => ({
  Scraper: class {
    login = scraper.login
    isLoggedIn = () => Promise.resolve(true)
    getCookies = () =>
      Promise.resolve([
        { key: 'auth_token', value: 'fresh-token' },
        { key: 'ct0', value: 'fresh-ct0' },
      ])
  },
}))

const originalFetchApi = TwitterOpenApi.fetchApi
const originalCwd = process.cwd()
let directory: string
let queries: string[]
let sentCookies: string[]

function setup(
  searches: Record<string, string>,
  respond: (rawQuery: string) => SearchResponse,
  { cookies = true } = {},
) {
  directory = createWorkspace(searches)
  if (cookies) writeCookies(directory)
  process.chdir(directory)
  TwitterOpenApi.fetchApi = createFetchStub(respond, queries, sentCookies)
}

/** Runs the job while driving the retry delays with fake timers. */
async function run(): Promise<void> {
  let done = false
  const job = generateRSS().finally(() => {
    done = true
  })
  // the rejection is observed by the final await
  job.catch(() => null)
  while (!done) {
    await vi.advanceTimersByTimeAsync(1000)
    await new Promise((resolve) => setImmediate(resolve))
  }
  await job
}

const read = (file: string) =>
  fs.readFileSync(path.join(directory, file), 'utf8')

function items(file: string): Record<string, unknown>[] {
  const parsed = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    isArray: (name) => name === 'item',
  }).parse(read(file)) as {
    rss: { channel: { item?: Record<string, unknown>[] } }
  }
  return parsed.rss.channel.item ?? []
}

beforeEach(() => {
  queries = []
  sentCookies = []
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
  vi.setSystemTime(new Date('2026-12-26T00:00:00Z'))
  vi.stubEnv('TWITTER_USERNAME', 'dummy-user')
  vi.stubEnv('TWITTER_PASSWORD', 'dummy-password')
  vi.stubEnv('SEARCH_WORD_PATH', undefined)
  vi.stubEnv('RSS_LANGUAGE', undefined)
  scraper.login.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  TwitterOpenApi.fetchApi = originalFetchApi
  process.chdir(originalCwd)
  fs.rmSync(directory, { recursive: true, force: true })
})

describe('parsing the fixture corpus', () => {
  test.each([
    [
      'normal',
      [
        {
          title: '2026-12-26 01:30:05',
          link: 'https://twitter.com/alice/status/101',
          guid: {
            '#text': 'https://twitter.com/alice/status/101',
            '@_isPermaLink': 'true',
          },
          'content:encoded':
            'Hello &lt;world&gt; &amp; &quot;friends&quot;\nsecond line',
          author: 'Alice (@alice)',
          pubDate: 'Fri, 25 Dec 2026 16:30:05 GMT',
        },
        {
          link: 'https://twitter.com/bob/status/102',
          'content:encoded': 'It&#039;s fine',
          author: 'Bob (@bob)',
        },
      ],
    ],
    [
      'media',
      [
        {
          'content:encoded':
            'pictures\n<hr>\n<img src="https://example.invalid/a.jpg?x=1&amp;y=&quot;2&quot;"><br>\n<img src="https://example.invalid/b.jpg"><br>',
        },
      ],
    ],
    ['promoted', [{ link: 'https://twitter.com/alice/status/302' }]],
    [
      'missing-fields',
      [{ link: 'https://twitter.com//status/401', author: '(@)' }],
    ],
    ['empty', []],
  ])('%s', async (name, expected) => {
    setup({ feed: 'query' }, () => ({ body: fixture(name) }))

    await run()

    const actual = items('output/feed.xml')
    expect(actual).toHaveLength(expected.length)
    expect(actual).toMatchObject(expected)
  })
})

describe('fetch failures', () => {
  test.each<[string, SearchResponse]>([
    ['HTTP error', { status: 500 }],
    ['network error', { networkError: true }],
    ['malformed body', { body: '{"data": {"search_by_raw_query": ' }],
  ])(
    '%s keeps the previous feed, writes the others and fails the run',
    async (_, failure) => {
      setup({ bad: 'bad', good: 'good' }, (query) =>
        query === 'bad' ? failure : { body: fixture('normal') },
      )
      fs.writeFileSync('output/bad.xml', 'previous')

      await expect(run()).rejects.toThrow(
        'Failed to generate 1 of 2 feeds: bad',
      )

      expect(read('output/bad.xml')).toBe('previous')
      expect(items('output/good.xml')).toHaveLength(2)
      // probe, three attempts for the failing query, one for the other
      expect(queries).toEqual(['twitter', 'bad', 'bad', 'bad', 'good'])
    },
  )

  test('a transient failure is retried', async () => {
    let calls = 0
    setup({ feed: 'query' }, (query) =>
      query === 'query' && ++calls === 1
        ? { status: 500 }
        : { body: fixture('normal') },
    )

    await run()

    expect(items('output/feed.xml')).toHaveLength(2)
  })
})

describe('configuration', () => {
  test('rejects search keys that map to the same file before any request', async () => {
    setup({ 'a b': 'x', ab: 'y' }, () => ({}))

    await expect(run()).rejects.toThrow('map to the same output file "ab.xml"')
    expect(queries).toEqual([])
  })

  test('reports a missing search file', async () => {
    setup({}, () => ({}))
    vi.stubEnv('SEARCH_WORD_PATH', 'missing.json')

    await expect(run()).rejects.toThrow('Search word file not found')
  })

  test('requires credentials', async () => {
    setup({}, () => ({}))
    vi.stubEnv('TWITTER_PASSWORD', undefined)

    await expect(run()).rejects.toThrow('TWITTER_PASSWORD is not set')
  })
})

describe('session', () => {
  const ok = () => ({ body: fixture('empty') })
  const savedToken = () =>
    (JSON.parse(read('data/twitter-cookies.json')) as { auth_token: string })
      .auth_token

  test('logs in and saves cookies with mode 0600 when there is no cache', async () => {
    setup({ feed: 'query' }, ok, { cookies: false })

    await run()

    expect(scraper.login).toHaveBeenCalledOnce()
    expect(savedToken()).toBe('fresh-token')
    expect(fs.statSync('data/twitter-cookies.json').mode & 0o777).toBe(0o600)
    // a fresh session is not probed
    expect(queries).toEqual(['query'])
  })

  test('tightens an existing permissive cookie file on save', async () => {
    setup({ feed: 'query' }, ok)
    writeCookies(directory, 0)
    fs.chmodSync('data/twitter-cookies.json', 0o644)

    await run()

    expect(savedToken()).toBe('fresh-token')
    expect(fs.statSync('data/twitter-cookies.json').mode & 0o777).toBe(0o600)
  })

  test('reuses valid cached cookies', async () => {
    setup({ feed: 'query' }, ok)

    await run()

    expect(scraper.login).not.toHaveBeenCalled()
    expect(queries).toEqual(['twitter', 'query'])
  })

  test.each([
    ['older than 90 days', 90 * 86_400_000 + 1, 1],
    ['exactly 90 days old', 90 * 86_400_000, 0],
  ])('cache %s', async (_, age, logins) => {
    setup({ feed: 'query' }, ok)
    writeCookies(directory, Date.now() - age)
    await generateRSS()

    expect(scraper.login).toHaveBeenCalledTimes(logins)
  })

  test.each([
    ['unparsable', '{'],
    ['wrongly shaped', '{"auth_token":1}'],
    ['null', 'null'],
  ])('an %s cache file triggers a login', async (_, content) => {
    setup({ feed: 'query' }, ok)
    fs.writeFileSync('data/twitter-cookies.json', content)

    await run()

    expect(scraper.login).toHaveBeenCalledOnce()
    expect(savedToken()).toBe('fresh-token')
  })

  test('HTTP 401 on the probe discards the cache and logs in again', async () => {
    setup({ feed: 'query' }, (query) =>
      query === 'twitter' ? { status: 401 } : ok(),
    )

    await run()

    expect(scraper.login).toHaveBeenCalledOnce()
    expect(savedToken()).toBe('fresh-token')
    // the search after the re-login uses the new session
    expect(sentCookies.at(-1)).toContain('auth_token=fresh-token')
  })

  test('any other probe error fails the run without logging in', async () => {
    setup({ feed: 'query' }, () => ({ status: 500 }))

    await expect(run()).rejects.toThrow('Response returned an error code')

    // the probe is retried and no search follows
    expect(queries).toEqual(['twitter', 'twitter', 'twitter'])
    expect(scraper.login).not.toHaveBeenCalled()
    expect(savedToken()).toBe('dummy-token')
  })

  test.each([
    'Response status: 503',
    'Service Unavailable',
    'Twitter error 399',
  ])('login is retried after "%s"', async (message) => {
    setup({ feed: 'query' }, ok, { cookies: false })
    scraper.login.mockRejectedValueOnce(new Error(message))

    await run()

    expect(scraper.login).toHaveBeenCalledTimes(2)
  })

  test.each(['wrong password', 'error 3990'])(
    'login is not retried after "%s"',
    async (message) => {
      setup({ feed: 'query' }, ok, { cookies: false })
      scraper.login.mockRejectedValueOnce(new Error(message))

      await expect(run()).rejects.toThrow(message)
      expect(scraper.login).toHaveBeenCalledOnce()
    },
  )
})

test('generateList lists only the feeds in output/', async () => {
  setup({ feed: 'from:someone' }, () => ({ body: fixture('normal') }))
  await run()
  fs.writeFileSync('output/notes.txt', 'ignored')

  generateList()

  const html = read('output/index.html')
  expect(html).toContain(
    `<a href='feed.xml'>feed</a>: <code>from:someone</code>`,
  )
  expect(html).not.toContain('notes.txt')
})
