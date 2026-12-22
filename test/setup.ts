import {
  CompressionStream,
  DecompressionStream,
  ReadableStream,
  TransformStream,
  WritableStream,
} from "node:stream/web"
import { cleanup, configure } from "@testing-library/react"
import { overlays } from "@ui-sdk/core/overlays"
import { afterEach, beforeAll, beforeEach } from "vitest"

import { loadLazyModules } from "@/components/ui/use-lazy-module"
import { ignoreAnnouncer, resetAnnouncer } from "@/lib/test-utils"

declare global {
  var __UI_SDK_STRICT__: boolean | undefined
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

globalThis.__UI_SDK_STRICT__ = true
globalThis.IS_REACT_ACT_ENVIRONMENT = true

// Workaround: Vitest's `vmForks`/`vmThreads` jsdom context omits Node's Web Streams globals and `performance.getEntriesByType`.
if (typeof globalThis.ReadableStream === "undefined") {
  Object.assign(globalThis, {
    ReadableStream,
    WritableStream,
    TransformStream,
    CompressionStream,
    DecompressionStream,
  })
}
if (typeof globalThis.performance !== "undefined" && typeof globalThis.performance.getEntriesByType !== "function") {
  const perfProto = Object.getPrototypeOf(globalThis.performance) as Partial<Performance> | null
  if (perfProto !== null && typeof perfProto.getEntriesByType !== "function") {
    perfProto.getEntriesByType = () => []
  }
  globalThis.performance.getEntriesByType = () => []
}

const isPlain = (value: object) => ["Object", "Array"].includes(value.constructor?.name ?? "Object")

/** `value` made of this realm's objects, arrays and dates. */
function ofThisRealm(value: unknown, seen = new Map<object, unknown>()): unknown {
  if (typeof value !== "object" || value === null) return value
  if (seen.has(value)) return seen.get(value)
  if (Object.prototype.toString.call(value) === "[object Date]") return new Date(Number(value))
  if (!isPlain(value)) return value
  const own: object = Array.isArray(value) ? [] : {}
  seen.set(value, own)
  for (const [key, entry] of Object.entries(value)) Reflect.set(own, key, ofThisRealm(entry, seen))
  return own
}

// Workaround: `vmForks` hands the page Node's own `structuredClone`, whose copies are another realm's objects. A
// library that asks for `prototype.constructor === Object`, as react-hook-form does before it copies, takes them for
// class instances and edits them in place. In a browser they are the page's own.
const cloneOfNode = globalThis.structuredClone
if (Object.getPrototypeOf(cloneOfNode({})) !== Object.prototype) {
  globalThis.structuredClone = <T>(value: T, options?: StructuredSerializeOptions) =>
    ofThisRealm(cloneOfNode(value, options)) as T
}

function noop() {}

if (typeof document !== "undefined") {
  configure({ defaultIgnore: ignoreAnnouncer })

  // Workaround: tests render components without the app's toast region, and the global toaster warns (a throw under
  // strict mode) when a toast stays open a second with no host: it fired in whichever later test ran then. This stands
  // in for the app's host.
  overlays.attachHost()

  // Workaround: jsdom gaps UI SDK needs filled (the ui-sdk skill's testing.md#jsdom).
  HTMLElement.prototype.showPopover = noop
  HTMLElement.prototype.hidePopover = noop
  Element.prototype.getAnimations = () => []
  Element.prototype.scrollIntoView = noop
  Element.prototype.checkVisibility = () => true
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList
  document.elementFromPoint = () => null
  document.elementsFromPoint = () => []
  // Workaround: jsdom's canvas getContext logs "not implemented"; return null quietly so feature detection falls back.
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  document.head.append(
    Object.assign(document.createElement("style"), { textContent: "[popover] { display: block !important }" }),
  )

  // Workaround: jsdom has no Element.scrollTo, which UI SDK calls to put back the boxes a popup's autofocus scrolled.
  // Tests that stub it delete theirs afterwards, so each test gets it again.
  beforeEach(() => {
    if (!Object.hasOwn(Element.prototype, "scrollTo")) Element.prototype.scrollTo = noop
  })

  afterEach(() => {
    cleanup()
    resetAnnouncer()
  })
}

// Spec: every part a block loads on its own is loaded before the tests, after their file has imported the blocks, so
// it renders at once, as in a browser that has it already; an app's tests call `loadLazyModules` the same way.
if (typeof document !== "undefined") beforeAll(loadLazyModules, 120_000)
