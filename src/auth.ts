import fs from 'node:fs'
import { Logger } from '@book000/node-utils'
import { Scraper } from '@the-convocation/twitter-scraper'
import { TwitterOpenApi } from 'twitter-openapi-typescript'
import { cycleTLSFetchWithProxy } from '#app/cycletls-fetch'
import { withRetry } from '#app/retry'

export const COOKIE_CACHE_FILE = './data/twitter-cookies.json'
// The workflow refreshes savedAt on every run, so the effective expiry is 90 days after the last successful run.
const COOKIE_EXPIRY_DAYS = 90
const PROBE_QUERY = 'twitter'

interface CachedCookies {
  auth_token: string
  ct0: string
  savedAt: number
}

function isValidCachedCookies(data: unknown): data is CachedCookies {
  if (typeof data !== 'object' || data === null) {
    return false
  }
  const obj = data as Record<string, unknown>
  return (
    typeof obj.auth_token === 'string' &&
    typeof obj.ct0 === 'string' &&
    typeof obj.savedAt === 'number'
  )
}

function loadCachedCookies(): CachedCookies | null {
  const logger = Logger.configure('loadCachedCookies')
  try {
    if (!fs.existsSync(COOKIE_CACHE_FILE)) {
      return null
    }
    const data: unknown = JSON.parse(fs.readFileSync(COOKIE_CACHE_FILE, 'utf8'))
    if (!isValidCachedCookies(data)) {
      logger.warn('Invalid cookie cache structure')
      return null
    }
    const expiryMs = COOKIE_EXPIRY_DAYS * 24 * 60 * 60 * 1000
    return Date.now() - data.savedAt > expiryMs ? null : data
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error : new Error(String(error))
    logger.warn('Failed to load cached cookies', errorMessage)
    return null
  }
}

function saveCookies(authToken: string, ct0: string): void {
  const dir = './data'
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  const data: CachedCookies = {
    auth_token: authToken,
    ct0,
    savedAt: Date.now(),
  }
  const file = fs.openSync(COOKIE_CACHE_FILE, 'a', 0o600)
  try {
    fs.fchmodSync(file, 0o600)
    fs.ftruncateSync(file, 0)
    fs.writeFileSync(file, JSON.stringify(data, null, 2))
  } finally {
    fs.closeSync(file)
  }
}

async function loginWithRetry(
  scraper: Scraper,
  username: string,
  password: string,
  email?: string,
  twoFactorSecret?: string,
  maxRetries = 5,
): Promise<void> {
  const logger = Logger.configure('loginWithRetry')
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      logger.info(`Login attempt ${attempt}/${maxRetries}...`)
      await scraper.login(username, password, email, twoFactorSecret)
      return
    } catch (error: unknown) {
      const is503 =
        error instanceof Error &&
        (error.message.includes('503') ||
          error.message.includes('Service Unavailable'))

      // error 399: Twitter blocked the login as suspicious activity; wait, then retry.
      // The word-boundary match avoids false positives such as "3990".
      const is399 = error instanceof Error && /\b399\b/.test(error.message)

      if (is503 && attempt < maxRetries) {
        const delay = Math.min(1000 * Math.pow(2, attempt - 1), 30_000)
        logger.warn(`503 error, retrying in ${delay / 1000}s...`)
        await new Promise((resolve) => setTimeout(resolve, delay))
      } else if (is399 && attempt < maxRetries) {
        // Twitter recommends waiting 15 minutes, but retry every 2 minutes to fit the workflow (bounded by maxRetries)
        const delay = 120_000
        logger.warn(
          `🚫 error 399 (suspicious activity), retrying in ${delay / 1000}s... (attempt ${attempt}/${maxRetries})`,
        )
        await new Promise((resolve) => setTimeout(resolve, delay))
      } else {
        throw error
      }
    }
  }
}

export async function loginAndSaveCookies(): Promise<{
  authToken: string
  ct0: string
}> {
  const logger = Logger.configure('loginAndSaveCookies')

  const username = process.env.TWITTER_USERNAME
  const password = process.env.TWITTER_PASSWORD
  if (!username || !password) {
    throw new Error('TWITTER_USERNAME or TWITTER_PASSWORD is not set')
  }

  logger.info('Logging in with twitter-scraper + CycleTLS...')
  const scraper = new Scraper({
    fetch: cycleTLSFetchWithProxy,
  })

  await loginWithRetry(
    scraper,
    username,
    password,
    process.env.TWITTER_EMAIL_ADDRESS,
    process.env.TWITTER_AUTH_CODE_SECRET,
  )

  if (!(await scraper.isLoggedIn())) {
    throw new Error('Login failed')
  }

  const cookies = await scraper.getCookies()
  const authToken = cookies.find((c) => c.key === 'auth_token')?.value
  const ct0 = cookies.find((c) => c.key === 'ct0')?.value

  if (!authToken || !ct0) {
    throw new Error('Failed to get auth_token or ct0 from cookies')
  }

  saveCookies(authToken, ct0)
  logger.info('Login successful, cookies saved')

  return { authToken, ct0 }
}

export async function getAuthCookies(): Promise<{
  authToken: string
  ct0: string
  fromCache: boolean
}> {
  const logger = Logger.configure('getAuthCookies')

  const cached = loadCachedCookies()
  if (cached) {
    logger.info('Using cached cookies')
    return { authToken: cached.auth_token, ct0: cached.ct0, fromCache: true }
  }

  return { ...(await loginAndSaveCookies()), fromCache: false }
}

export type TwitterClient = Awaited<
  ReturnType<TwitterOpenApi['getClientFromCookies']>
>

function isUnauthorizedError(error: unknown): boolean {
  // ResponseError is not exported from the package entry point, so match it by name.
  return (
    error instanceof Error &&
    error.name === 'ResponseError' &&
    (error as { response?: { status?: number } }).response?.status === 401
  )
}

/**
 * Probes the session with the same search endpoint the run depends on.
 * Only HTTP 401 means the session is invalid; any other error is retried and then propagates.
 */
export async function isCachedSessionValid(
  client: TwitterClient,
): Promise<boolean> {
  const logger = Logger.configure('isCachedSessionValid')
  return withRetry(
    async () => {
      try {
        await client.getTweetApi().getSearchTimeline({
          rawQuery: PROBE_QUERY,
          product: 'Latest',
        })
        return true
      } catch (error: unknown) {
        if (isUnauthorizedError(error)) {
          return false
        }
        throw error
      }
    },
    {
      maxRetries: 3,
      baseDelayMs: 2000,
      logger,
      operationName: 'Cookie validation',
    },
  )
}
