import 'dotenv/config'
import fs from 'node:fs'
import { Logger } from '@book000/node-utils'
import { cycleTLSExit } from '@the-convocation/twitter-scraper/cycletls'
import { exitCycleTLS } from '#app/cycletls-fetch'
import { generateList, generateRSS } from '#app/generate'

// Exit quietly on EPIPE (broken pipe).
// The uncaughtException handler of @book000/node-utils writes a log line, which raises
// EPIPE again and loops forever; handling it here prevents that.
process.stdout.on('error', (err: NodeJS.ErrnoException) => {
  // eslint-disable-next-line unicorn/no-process-exit
  if (err.code === 'EPIPE') process.exit(0)
})
process.stderr.on('error', (err: NodeJS.ErrnoException) => {
  // eslint-disable-next-line unicorn/no-process-exit
  if (err.code === 'EPIPE') process.exit(0)
})
process.on('uncaughtException', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EPIPE') process.exit(0)
})

async function cleanup(): Promise<void> {
  await exitCycleTLS()
  // twitter-scraper keeps its own CycleTLS instance
  try {
    cycleTLSExit()
  } catch {
    // Ignore the error when it was never initialized
  }
}

async function main() {
  const logger = Logger.configure('main')

  if (!fs.existsSync('output')) {
    fs.mkdirSync('output')
  }

  let exitCode = 0
  try {
    await generateRSS()
    generateList()
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error : new Error(String(error))
    logger.error('Fatal error occurred', errorMessage)
    exitCode = 1
  } finally {
    await cleanup()
  }

  // eslint-disable-next-line unicorn/no-process-exit
  process.exit(exitCode)
}

;(async () => {
  await main()
})()
