"use client"

import { Fragment, type ReactNode } from "react"

import type { RouterAdapter } from "../navigation/router.ts"
import {
  TEST_HARNESS_KEY,
  useTestHarness,
  type AppTestHarnessHandle,
  type TestResetOptions,
  type TestSettledOptions,
} from "./hooks/use-test-harness.ts"

export { TEST_HARNESS_KEY, type AppTestHarnessHandle, type TestResetOptions, type TestSettledOptions }

export type AppTestHarnessProps = {
  /** Enables the harness; when `false`, renders `children` untouched with zero overhead. Default `true`. */
  enabled?: boolean | undefined
  /** Exposes the handle on `globalThis.__eskaisTestHarness` for Playwright / CDP. Default `true`. */
  expose?: boolean | undefined
  /** Optional router adapter used by `reset({ route })` when mounted outside `<DataLayer>` or overriding its router. */
  router?: RouterAdapter | undefined
  /** App-specific cleanup called during `reset()` (dismiss toasts, reset an in-memory backend, clear singletons). */
  onReset?: (() => void | Promise<void>) | undefined
  /** Extra settlement wait called during `settled()` (e.g. pending lazy route loads or custom async queues). */
  onSettled?: (() => void | Promise<void>) | undefined
  /** Receives the handle on mount and `undefined` on unmount (for in-process tests without reading `globalThis`). */
  onHandle?: ((handle: AppTestHarnessHandle | undefined) => void) | undefined
  children: ReactNode
}

function ActiveTestHarness({
  expose,
  router,
  onReset,
  onSettled,
  onHandle,
  children,
}: {
  expose: boolean
  router: RouterAdapter | undefined
  onReset: (() => void | Promise<void>) | undefined
  onSettled: (() => void | Promise<void>) | undefined
  onHandle: ((handle: AppTestHarnessHandle | undefined) => void) | undefined
  children: ReactNode
}) {
  const epoch = useTestHarness({ enabled: true, expose, router, onReset, onSettled, onHandle })
  return <Fragment key={epoch}>{children}</Fragment>
}

/**
 * Wraps an app (under `<DataLayer>` or standalone in any `eskais-ui` app) to provide atomic reused-tab test resets
 * (`reset()` cancels and clears TanStack Query when present, clears dialogs and storage, resets live `Controller`s,
 * runs `onReset`, navigates and remounts the React tree) and deterministic `settled()` waiting (controllers,
 * queries/mutations, `onSettled` and finite UI SDK transitions).
 */
export function AppTestHarness({
  enabled = true,
  expose = true,
  router,
  onReset,
  onSettled,
  onHandle,
  children,
}: AppTestHarnessProps) {
  if (!enabled) return children
  return (
    <ActiveTestHarness expose={expose} router={router} onReset={onReset} onSettled={onSettled} onHandle={onHandle}>
      {children}
    </ActiveTestHarness>
  )
}
