// @book000/node-utils registers process handlers on import that make Vitest
// ignore unhandled errors; remove the ones it adds.
const events = ['uncaughtException', 'unhandledRejection'] as const
const before = events.map((event) => process.listeners(event))
await import('@book000/node-utils')
for (const [index, event] of events.entries()) {
  for (const listener of process.listeners(event)) {
    if (!before[index].includes(listener))
      process.removeListener(event, listener)
  }
}
export {}
