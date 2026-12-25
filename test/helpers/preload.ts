// Loaded before the application in the smoke test: stubs HTTP and collapses retry delays.
import { createFetchStub, fixture } from './twitter'

globalThis.fetch = createFetchStub((rawQuery) =>
  rawQuery.includes('broken') && process.env.SMOKE_FAIL === '1'
    ? { status: 500 }
    : { body: fixture('normal') },
)

const realSetTimeout = setTimeout
globalThis.setTimeout = ((handler: () => void) =>
  realSetTimeout(handler, 0)) as typeof setTimeout
