import fs from 'node:fs'
import { expect, test } from 'vitest'
import { repositoryPath } from './helpers/twitter'

test('Dockerfile pnpm image tag matches packageManager', () => {
  const { packageManager } = JSON.parse(
    fs.readFileSync(repositoryPath('package.json'), 'utf8'),
  ) as { packageManager: string }
  const expected = packageManager.split('@', 2)[1].split('+', 1)[0]
  const tags = fs
    .readFileSync(repositoryPath('Dockerfile'), 'utf8')
    .matchAll(/ghcr\.io\/pnpm\/pnpm:([\d.]+)/g)
    .map((match) => match[1])
    .toArray()

  expect(tags.length).toBeGreaterThan(0)
  for (const tag of tags) expect(tag).toBe(expected)
})
