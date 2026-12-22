import { vi } from "vitest"

import type { EventSourceLike } from "../../src/entry/live.ts"

export class FakeSource implements EventSourceLike {
  readonly listeners = new Map<string, ((event: MessageEvent<unknown>) => void)[]>()
  closed = false
  constructor(readonly url: string) {}
  addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  close() {
    this.closed = true
  }
  fire(type: string, data?: unknown) {
    const event = new MessageEvent(type, { data: data === undefined ? undefined : JSON.stringify(data) })
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

export function fakeSources() {
  const sources: FakeSource[] = []
  const open = vi.fn((url: string) => {
    const source = new FakeSource(url)
    sources.push(source)
    return source
  })
  return { sources, open, last: () => sources.at(-1)! }
}
