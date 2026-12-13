import type { UploadResume } from "./transport.ts"

/** Where `chunked` and `tus` keep a file's session past a reload, by the file's fingerprint and target. */
export type UploadResumeStore = {
  get(key: string): unknown
  set(key: string, state: unknown): void
  delete(key: string): void
}

/** A file's name, size, date and target: the same file picked again after a reload finds its session. */
export const resumeKeyOf = (file: File, target: unknown) =>
  JSON.stringify([file.name, file.size, file.lastModified, target === undefined ? null : String(target)])

/** A state that lives as long as its holder: one queue item, or one `upload.send`. */
export function memoryResume(): UploadResume {
  let state: unknown
  return {
    get: () => state,
    set: (next) => {
      state = next
    },
    clear: () => {
      state = undefined
    },
  }
}

export function storedResume(store: UploadResumeStore, key: string): UploadResume {
  return {
    get: () => store.get(key),
    set: (state) => store.set(key, state),
    clear: () => store.delete(key),
  }
}

function storage() {
  try {
    return "localStorage" in globalThis ? globalThis.localStorage : undefined
  } catch {
    return undefined
  }
}

/**
 * `localStorage` under `prefix`: a person who reloads mid-upload and picks the same file again continues where it
 * stopped. A browser can't read the file again by itself, so the person picks it. Without storage it keeps nothing.
 */
export function localResumeStore(prefix = "eskais-upload:"): UploadResumeStore {
  return {
    get(key) {
      try {
        const raw = storage()?.getItem(prefix + key)
        if (raw === null || raw === undefined) return undefined
        const state: unknown = JSON.parse(raw)
        return state
      } catch {
        return undefined
      }
    },
    set(key, state) {
      try {
        storage()?.setItem(prefix + key, JSON.stringify(state))
      } catch {
        // Workaround: a full or blocked storage only loses the resume, never the upload.
      }
    },
    delete(key) {
      try {
        storage()?.removeItem(prefix + key)
      } catch {
        // Workaround: as above.
      }
    },
  }
}
