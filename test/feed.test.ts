import { XMLParser } from 'fast-xml-parser'
import { describe, expect, test } from 'vitest'
import {
  buildFeed,
  escapeHtml,
  renderIndex,
  sanitizeFileName,
  toItems,
} from '#app/feed'

const parse = (xml: string) =>
  new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(
    xml,
  ) as {
    rss: Record<string, unknown> & { channel: Record<string, unknown> }
  }

describe('sanitizeFileName', () => {
  test.each([
    ['../../etc/passwd', 'etcpasswd'],
    [String.raw`a\b/c:d*e?f"g<h>i|j k`, 'abcdefghijk'],
    ['#日本語', '#日本語'],
  ])('%s cannot escape output/', (input, expected) => {
    expect(sanitizeFileName(input)).toBe(expected)
  })

  test.each(['', '.', '..', '/ /', '....'])('rejects %j', (input) => {
    expect(() => sanitizeFileName(input)).toThrow('Invalid file name')
  })
})

test('escapeHtml escapes the five HTML metacharacters', () => {
  expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#039;')
})

test('toItems accepts an empty result', () => {
  expect(toItems([])).toEqual([])
})

test('buildFeed uses the exact RSS namespace URIs and channel fields', () => {
  const { rss } = parse(buildFeed('name', 'a b&c', 'en', []))

  expect(rss).toMatchObject({
    '@_version': '2.0',
    '@_xmlns:dc': 'http://purl.org/dc/elements/1.1/',
    // eslint-disable-next-line unicorn/prefer-https -- Namespace names are exact identifiers.
    '@_xmlns:content': 'http://purl.org/rss/1.0/modules/content/',
    '@_xmlns:atom': 'http://www.w3.org/2005/Atom',
    channel: {
      title: 'name',
      description: 'a b&c',
      link: 'https://twitter.com/search?q=a%20b%26c&f=live',
      language: 'en',
    },
  })
})

describe('renderIndex', () => {
  const feed = (title: string, description: string) =>
    buildFeed(title, description, 'ja', [])

  test('encodes file names and escapes link attributes, titles and queries', () => {
    const html = renderIndex('{{ RSS-FILES }}', [
      { file: "O'Reilly.xml", xml: feed('<b>', 'a & "b"') },
      { file: '日本語.xml', xml: feed('Title', 'q') },
    ])

    expect(html).toContain(
      `<a href='O&#039;Reilly.xml'>&lt;b&gt;</a>: <code>a &amp; &quot;b&quot;</code>`,
    )
    expect(html).toContain(`href='%E6%97%A5%E6%9C%AC%E8%AA%9E.xml'`)
  })

  test('keeps number-like titles as text', () => {
    const html = renderIndex('{{ RSS-FILES }}', [
      { file: '007.xml', xml: feed('007', '1e3') },
    ])

    expect(html).toContain('>007</a>: <code>1e3</code>')
  })

  test('does not expand replacement patterns found in a title', () => {
    const html = renderIndex('<{{ RSS-FILES }}>', [
      { file: 'a.xml', xml: feed("$& $'", 'q') },
    ])

    expect(html).toContain('$&amp; $&#039;</a>')
  })
})
