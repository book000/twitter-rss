import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

test('Dockerfile pnpm image tag matches packageManager', () => {
  const pkg = JSON.parse(
    fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  )
  const expected = pkg.packageManager.split('@', 2)[1].split('+', 1)[0]
  const dockerfile = fs.readFileSync(
    new URL('../Dockerfile', import.meta.url),
    'utf8',
  )
  const tags = dockerfile
    .matchAll(/ghcr\.io\/pnpm\/pnpm:([\d.]+)/g)
    .map((m) => m[1])
    .toArray()
  assert.ok(tags.length > 0)
  for (const tag of tags) assert.equal(tag, expected)
})
