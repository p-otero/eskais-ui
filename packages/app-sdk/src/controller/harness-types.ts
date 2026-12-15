export const TEST_HARNESS_KEY = "__eskaisTestHarness"
export const TEST_HARNESS_READY_EVENT = "eskais:test-harness-ready"

export type TestResetOptions = {
  /** Navigate inside the same tab without reloading the document. */
  route?: string | undefined
  /** Clear `localStorage` and `sessionStorage` (default `true`). */
  storage?: boolean | undefined
  /** Cancel in-flight queries and clear `QueryClient` cache (default `true`). */
  cache?: boolean | undefined
  /** Bump the React root `key` to wipe local `useState`, `useRef` and Context across custom components (default `true`). */
  remount?: boolean | undefined
  /** Wait for `settled()` after resetting (default `true`). */
  settle?: boolean | undefined
  /** Maximum milliseconds to wait while settling (default `10_000`). */
  timeoutMs?: number | undefined
}

export type TestSettledOptions = {
  /** Maximum milliseconds to wait before rejecting (default `10_000`). */
  timeoutMs?: number | undefined
}
