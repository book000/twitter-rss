import fs from 'node:fs'
import { Logger } from '@book000/node-utils'
import { TwitterOpenApi } from 'twitter-openapi-typescript'
import {
  COOKIE_CACHE_FILE,
  getAuthCookies,
  isCachedSessionValid,
  loginAndSaveCookies,
} from '#app/auth'
import { buildFeed, renderIndex, sanitizeFileName, toItems } from '#app/feed'
import { withRetry } from '#app/retry'

export async function generateRSS() {
  const logger = Logger.configure('generateRSS')
  logger.info('Generating RSS...')

  const searchWordPath = process.env.SEARCH_WORD_PATH ?? 'data/searches.json'
  type SearchesModel = Record<string, string>
  let searchWords: SearchesModel
  try {
    if (!fs.existsSync(searchWordPath)) {
      throw new Error(`Search word file not found: ${searchWordPath}`)
    }
    searchWords = JSON.parse(fs.readFileSync(searchWordPath, 'utf8'))
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error : new Error(String(error))
    logger.error(
      `Failed to load search words from ${searchWordPath}`,
      errorMessage,
    )
    throw errorMessage
  }

  const filenames = new Map<string, string>()
  for (const key of Object.keys(searchWords)) {
    const filename = sanitizeFileName(key)
    const existingKey = filenames.get(filename)
    if (existingKey !== undefined) {
      throw new Error(
        `Search keys "${existingKey}" and "${key}" map to the same output file "${filename}.xml"`,
      )
    }
    filenames.set(filename, key)
  }

  if (!process.env.TWITTER_USERNAME || !process.env.TWITTER_PASSWORD) {
    throw new Error('TWITTER_USERNAME, TWITTER_PASSWORD is not set')
  }

  const cookies = await getAuthCookies()

  logger.info('Creating twitter-openapi client...')
  const api = new TwitterOpenApi()
  let client = await api.getClientFromCookies({
    auth_token: cookies.authToken,
    ct0: cookies.ct0,
  })

  if (cookies.fromCache) {
    if (await isCachedSessionValid(client)) {
      logger.info('Cached cookies are valid')
    } else {
      logger.warn('Cached cookies were rejected (HTTP 401), logging in again')
      fs.rmSync(COOKIE_CACHE_FILE, { force: true })
      const fresh = await loginAndSaveCookies()
      client = await api.getClientFromCookies({
        auth_token: fresh.authToken,
        ct0: fresh.ct0,
      })
    }
  }

  const rssLanguage = process.env.RSS_LANGUAGE ?? 'ja'

  const failedKeys: string[] = []
  for (const key in searchWords) {
    const searchWord = searchWords[key]
    const startAt = new Date()
    logger.info(`Searching: ${searchWord}`)

    try {
      const results = await withRetry(
        () =>
          client.getTweetApi().getSearchTimeline({
            rawQuery: searchWord,
            product: 'Latest',
          }),
        {
          maxRetries: 3,
          baseDelayMs: 2000,
          logger,
          operationName: `Search "${searchWord}"`,
        },
      )

      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      const items = toItems(results.data.data ?? [])
      const feed = buildFeed(key, searchWord, rssLanguage, items)

      const filename = sanitizeFileName(key)
      fs.writeFileSync('output/' + filename + '.xml', feed)
      const endAt = new Date()
      logger.info(
        `Generated: ${filename}.xml. Found ${items.length} items (${
          endAt.getTime() - startAt.getTime()
        }ms)`,
      )
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error : new Error(String(error))
      logger.error(`Error searching for "${searchWord}"`, errorMessage)
      failedKeys.push(key)
    }
  }

  if (failedKeys.length > 0) {
    throw new Error(
      `Failed to generate ${failedKeys.length} of ${Object.keys(searchWords).length} feeds: ${failedKeys.join(', ')}`,
    )
  }
}

export function generateList() {
  const logger = Logger.configure('generateList')
  logger.info('Generating list...')
  const feeds = fs
    .readdirSync('output')
    .filter((file) => file.endsWith('.xml'))
    .map((file) => ({
      file,
      xml: fs.readFileSync('output/' + file, 'utf8'),
    }))
  const template = fs.readFileSync('template.html', 'utf8')
  fs.writeFileSync('output/index.html', renderIndex(template, feeds))
  logger.info(`Generated`)
}
