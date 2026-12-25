import { beforeEach, describe, expect, test, vi } from 'vitest'
import { cycleTLSFetchWithProxy } from '#app/cycletls-fetch'

const cycletls = vi.hoisted(() => {
  const exit = vi.fn(() => Promise.resolve())
  const request = Object.assign(vi.fn(), { exit })
  return { request, exit, init: vi.fn(() => Promise.resolve(request)) }
})

vi.mock('cycletls', () => ({ default: cycletls.init }))

interface Options {
  headers: Record<string, string>
  userAgent: string
  body?: string
  proxy?: string
}

const sent = () => cycletls.request.mock.lastCall as [string, Options, string]

beforeEach(() => {
  cycletls.request.mockReset()
  cycletls.request.mockResolvedValue({ status: 200, headers: {}, data: 'ok' })
  for (const name of ['PROXY_SERVER', 'PROXY_USERNAME', 'PROXY_PASSWORD']) {
    vi.stubEnv(name, undefined)
  }
})

test.each<[string, RequestInfo | URL]>([
  ['string', 'https://example.invalid/'],
  ['URL', new URL('https://example.invalid/')],
  ['Request', new Request('https://example.invalid/')],
])('accepts a %s input', async (_, input) => {
  await cycleTLSFetchWithProxy(input)

  expect(sent()[0]).toBe('https://example.invalid/')
  expect(sent()[2]).toBe('get')
  expect(sent()[1]).not.toHaveProperty('proxy')
})

test.each<[string, HeadersInit]>([
  ['Headers', new Headers({ 'x-a': '1' })],
  ['object', { 'x-a': '1' }],
  [
    'iterable',
    {
      [Symbol.iterator]: () => [['x-a', '1']][Symbol.iterator](),
    } as unknown as HeadersInit,
  ],
])('converts %s headers', async (_, headers) => {
  await cycleTLSFetchWithProxy('https://example.invalid/', { headers })

  expect(sent()[1].headers).toEqual({ 'x-a': '1' })
})

// Known bug, left unchanged here: arrays also have entries(), which yields [index, pair],
// so the Array.isArray branch is unreachable. Turn into a normal test when fixing it.
test.fails('converts array headers', async () => {
  await cycleTLSFetchWithProxy('https://example.invalid/', {
    headers: [['x-a', '1']],
  })

  expect(sent()[1].headers).toEqual({ 'x-a': '1' })
})

test.each<[string, BodyInit, string]>([
  ['string', 'a=1', 'a=1'],
  ['URLSearchParams', new URLSearchParams({ a: '1' }), 'a=1'],
  ['other', { a: 1 } as unknown as BodyInit, '{"a":1}'],
])('serializes a %s body', async (_, body, expected) => {
  await cycleTLSFetchWithProxy('https://example.invalid/', {
    method: 'post',
    body,
  })

  expect(sent()[1].body).toBe(expected)
  expect(sent()[2]).toBe('post')
})

test("keeps the caller's User-Agent regardless of its case", async () => {
  await cycleTLSFetchWithProxy('https://example.invalid/', {
    headers: { 'User-Agent': 'custom' },
  })
  expect(sent()[1].userAgent).toBe('custom')

  await cycleTLSFetchWithProxy('https://example.invalid/', {
    headers: { 'user-agent': 'lower' },
  })
  expect(sent()[1].userAgent).toBe('lower')

  await cycleTLSFetchWithProxy('https://example.invalid/')
  expect(sent()[1].userAgent).toContain('Chrome/')
})

describe('proxy', () => {
  test.each([
    ['proxy.invalid:8080', undefined, undefined, 'http://proxy.invalid:8080'],
    ['https://proxy.invalid', 'user', undefined, 'https://proxy.invalid'],
    [
      'proxy.invalid:8080',
      'u@x',
      'p:w',
      'http://u%40x:p%3Aw@proxy.invalid:8080/',
    ],
  ])('%s', async (server, username, password, expected) => {
    vi.stubEnv('PROXY_SERVER', server)
    vi.stubEnv('PROXY_USERNAME', username)
    vi.stubEnv('PROXY_PASSWORD', password)

    await cycleTLSFetchWithProxy('https://example.invalid/')

    expect(sent()[1].proxy).toBe(expected)
  })

  test('rejects an invalid PROXY_SERVER without echoing the password', async () => {
    vi.stubEnv('PROXY_SERVER', 'http://[')
    vi.stubEnv('PROXY_USERNAME', 'user')
    vi.stubEnv('PROXY_PASSWORD', 'secret-value')

    await expect(
      cycleTLSFetchWithProxy('https://example.invalid/'),
    ).rejects.toThrow(/^(?!.*secret-value).*Invalid PROXY_SERVER URL/)
    expect(cycletls.request).not.toHaveBeenCalled()
  })
})

test.each([
  [undefined, ''],
  ['text', 'text'],
  [{ a: 1 }, '{"a":1}'],
])('converts response data %j', async (data, expected) => {
  cycletls.request.mockResolvedValue({
    status: 418,
    headers: { 'x-one': '1', 'x-many': ['a', 'b'] },
    data,
  })

  const response = await cycleTLSFetchWithProxy('https://example.invalid/')

  expect(response.status).toBe(418)
  expect(response.headers.get('x-one')).toBe('1')
  expect(response.headers.get('x-many')).toBe('a, b')
  await expect(response.text()).resolves.toBe(expected)
})

test('shares one CycleTLS instance and exits it', async () => {
  vi.resetModules()
  cycletls.init.mockClear()
  cycletls.exit.mockClear()
  const transport = await import('#app/cycletls-fetch')

  await transport.exitCycleTLS()
  expect(cycletls.exit).not.toHaveBeenCalled()

  await Promise.all([
    transport.cycleTLSFetchWithProxy('https://example.invalid/'),
    transport.cycleTLSFetchWithProxy('https://example.invalid/'),
  ])
  await transport.exitCycleTLS()

  expect(cycletls.init).toHaveBeenCalledOnce()
  expect(cycletls.exit).toHaveBeenCalledOnce()
})
