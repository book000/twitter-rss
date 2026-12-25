import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, test } from 'vitest'
import {
  createWorkspace,
  repositoryPath,
  writeCookies,
} from './helpers/twitter'

let directory: string

/** Runs the real entry point as a separate process, with HTTP stubbed by the preload. */
function runEntryPoint(env: NodeJS.ProcessEnv = {}) {
  return spawnSync(
    process.execPath,
    [
      '--import',
      import.meta.resolve('tsx'),
      '--import',
      pathToFileURL(repositoryPath('test/helpers/preload.ts')).href,
      repositoryPath('src/main.ts'),
    ],
    {
      cwd: directory,
      encoding: 'utf8',
      timeout: 25_000,
      // explicit environment: only PATH is inherited from the developer
      env: {
        PATH: process.env.PATH,
        TSX_TSCONFIG_PATH: repositoryPath('tsconfig.json'),
        TWITTER_USERNAME: 'dummy-user',
        TWITTER_PASSWORD: 'dummy-password',
        ...env,
      },
    },
  )
}

const read = (file: string) =>
  fs.readFileSync(path.join(directory, file), 'utf8')

beforeEach(() => {
  directory = createWorkspace({ first: 'from:a', second: 'broken' })
  writeCookies(directory)
})

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true })
})

test('writes the feeds and the index, identically on a second run', () => {
  const firstRun = runEntryPoint()
  expect(firstRun.status, firstRun.stdout + firstRun.stderr).toBe(0)
  const xml = read('output/first.xml')

  expect(xml.match(/<item>/g)).toHaveLength(2)
  expect(read('output/index.html')).toContain(`<a href='first.xml'>first</a>`)
  expect(read('output/index.html')).toContain(`<a href='second.xml'>second</a>`)

  expect(runEntryPoint().status).toBe(0)
  expect(read('output/first.xml')).toBe(xml)
})

test('exits non-zero and keeps the previous feed when a search fails', () => {
  fs.writeFileSync(path.join(directory, 'output/second.xml'), 'previous')

  const result = runEntryPoint({ SMOKE_FAIL: '1' })

  expect(result.status).toBe(1)
  expect(result.stdout + result.stderr).toContain(
    'Failed to generate 1 of 2 feeds: second',
  )
  expect(read('output/second.xml')).toBe('previous')
})
