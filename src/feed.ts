import XMLBuilder from 'fast-xml-builder'
import { XMLParser } from 'fast-xml-parser'
import type { TweetApiUtilsData } from 'twitter-openapi-typescript'
import { Item } from '#app/model/collect-result'

/**
 * Turns a `data/searches.json` key into a file name that cannot escape `output/`.
 *
 * @throws {Error} If nothing usable remains after sanitization
 */
export function sanitizeFileName(fileName: string): string {
  let sanitized = fileName.replaceAll(/[ "*/:<>?\\|/]/g, '').trim()

  // One pass is enough (a run of n dots becomes n % 2 dots, and surviving dots are never adjacent); the loop is defensive.
  while (sanitized.includes('..')) {
    sanitized = sanitized.replaceAll('..', '')
  }

  if (!sanitized || sanitized === '.' || sanitized === '..') {
    throw new Error('Invalid file name after sanitization')
  }

  return sanitized
}

interface TweetData {
  fullText: string
  screenName: string
  username: string
  createdAt: string
  idStr: string
  mediaUrls: string[]
}

/** Escapes `& < > " '` so the result is safe in HTML text and quoted attribute values. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function getContent(tweet: TweetData): string {
  const tweetText = escapeHtml(tweet.fullText)
  const mediaUrls = tweet.mediaUrls

  return [
    tweetText.trim(),
    mediaUrls.length > 0 ? '<hr>' : '',
    mediaUrls.map((url) => `<img src="${escapeHtml(url)}"><br>`).join('\n'),
  ].join('\n')
}

/** Maps search results to RSS items, dropping promoted tweets (advertisements). */
export function toItems(tweets: TweetApiUtilsData[]): Item[] {
  const organicTweets = tweets.filter(
    (tweetResult) => !tweetResult.promotedMetadata,
  )
  return organicTweets.map((tweetResult) => {
    const tweet = tweetResult.tweet
    const user = tweetResult.user
    const legacy = tweet.legacy
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const userLegacy = user?.legacy

    const fullText = legacy?.fullText ?? ''
    const screenName = userLegacy?.screenName ?? ''
    const username = userLegacy?.name ?? ''
    const createdAt = legacy?.createdAt ?? ''
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const idStr = legacy?.idStr ?? tweet.restId ?? ''

    const mediaUrls: string[] = []
    const extendedEntities = legacy?.extendedEntities
    if (extendedEntities?.media) {
      for (const media of extendedEntities.media) {
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        const mediaUrl = media.mediaUrlHttps ?? ''
        if (mediaUrl) {
          mediaUrls.push(mediaUrl)
        }
      }
    }

    const tweetData: TweetData = {
      fullText,
      screenName,
      username,
      createdAt,
      idStr,
      mediaUrls,
    }

    // The title is the post time in JST (fixed UTC+9 offset, no DST handling)
    const title = createdAt
      ? new Date(new Date(createdAt).getTime() + 9 * 60 * 60 * 1000)
          .toISOString()
          .replace(/T/, ' ')
          .replace(/Z/, '')
          .replace(/\.\d+$/, '')
      : ''

    const content = getContent(tweetData)

    const tweetUrl = `https://twitter.com/${screenName}/status/${idStr}`
    return {
      title,
      link: tweetUrl,
      guid: {
        '@_isPermaLink': true,
        '#text': tweetUrl,
      },
      'content:encoded': content,
      author: `${username} (@${screenName})`,
      pubDate: createdAt ? new Date(createdAt).toUTCString() : '',
    }
  })
}

/** Serializes one search as an RSS 2.0 document. */
export function buildFeed(
  key: string,
  searchWord: string,
  language: string,
  items: Item[],
): string {
  const builder = new XMLBuilder({
    ignoreAttributes: false,
    suppressBooleanAttributes: false,
    format: true,
  })

  const obj = {
    '?xml': {
      '@_version': '1.0',
      // eslint-disable-next-line unicorn/text-encoding-identifier-case
      '@_encoding': 'UTF-8',
    },
    rss: {
      '@_version': '2.0',
      '@_xmlns:dc': 'http://purl.org/dc/elements/1.1/',
      // eslint-disable-next-line unicorn/prefer-https -- Namespace names are exact identifiers.
      '@_xmlns:content': 'http://purl.org/rss/1.0/modules/content/',
      '@_xmlns:atom': 'http://www.w3.org/2005/Atom',
      channel: {
        title: key,
        description: searchWord,
        link:
          'https://twitter.com/search?q=' +
          encodeURIComponent(searchWord) +
          '&f=live',
        generator: 'book000/twitter-rss',
        language,
        item: items,
      },
    },
  }

  const feed: {
    toString: () => string
  } = builder.build(obj)

  return feed.toString()
}

/** Renders `output/index.html` from the template and the generated feed files. */
export function renderIndex(
  template: string,
  feeds: { file: string; xml: string }[],
): string {
  const list = feeds.map(({ file, xml }) => {
    const parser = new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
    })

    const feed: {
      rss: {
        channel: {
          title: string
          description: string
        }
      }
    } = parser.parse(xml)
    const title = feed.rss.channel.title
    const description = feed.rss.channel.description
    return `<li><a href='${escapeHtml(
      encodeURIComponent(file),
    )}'>${escapeHtml(title)}</a>: <code>${escapeHtml(description)}</code></li>`
  })
  return template.replace(
    '{{ RSS-FILES }}',
    () => '<ul>' + list.join('\n') + '</ul>',
  )
}
