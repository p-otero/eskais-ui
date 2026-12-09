import { isString } from "../core/guards.ts"
import type { Upload } from "./upload.ts"
import type { UploadRemoveContext } from "./transport.ts"

/**
 * The files a form sent that no save has kept yet. `drop` removes one from storage once the person takes it out of the
 * field or replaces it, `commit` keeps them all once the form saves, and `discard` removes what's left when the form
 * closes without saving. Only a transport with `remove` deletes anything; a file stored before stays.
 */
export type UploadTracker = {
  /** A file this form's field sent. */
  created<Ref>(upload: Upload<Ref>, ref: Ref, context?: UploadRemoveContext): void
  /** The person took it out of the field: removed from storage when this form sent it and nothing saved it. */
  drop(ref: unknown): void
  /** The form saved: what it sent stays. */
  commit(): void
  /** The form closed without saving: removes every file it sent. */
  discard(): void
  /** How many sent files no save has kept. */
  readonly size: number
}

const keyOf = (ref: unknown) => (isString(ref) ? ref : JSON.stringify(ref))

/** Removals run in the background; a failed one leaves the file to the store's own cleanup (a temporary prefix). */
export function createUploadTracker(): UploadTracker {
  const held = new Map<string, () => Promise<boolean>>()
  const run = (key: string) => {
    const remove = held.get(key)
    held.delete(key)
    void remove?.().catch(() => false)
  }
  return {
    created(upload, ref, context = {}) {
      held.set(keyOf(ref), () => upload.remove(ref, context))
    },
    drop(ref) {
      run(keyOf(ref))
    },
    commit() {
      held.clear()
    },
    discard() {
      for (const key of held.keys()) run(key)
    },
    get size() {
      return held.size
    },
  }
}
