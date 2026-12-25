import { Logger } from '@book000/node-utils'

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries?: number
    baseDelayMs?: number
    maxDelayMs?: number
    logger?: ReturnType<typeof Logger.configure>
    operationName?: string
  } = {},
): Promise<T> {
  const {
    maxRetries = 3,
    baseDelayMs = 1000,
    maxDelayMs = 30_000,
    logger,
    operationName = 'operation',
  } = options

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error: unknown) {
      const isLastAttempt = attempt >= maxRetries

      if (isLastAttempt) {
        throw error
      }

      const delay = Math.min(baseDelayMs * Math.pow(2, attempt - 1), maxDelayMs)
      logger?.warn(
        `${operationName} failed (attempt ${attempt}/${maxRetries}), retrying in ${delay / 1000}s...`,
      )
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }

  // Unreachable: loop always returns on success or throws on last attempt
  // This satisfies TypeScript's control flow analysis
  throw new Error(`${operationName} failed after ${maxRetries} attempts`)
}
