import { isFunction } from "./guards.ts"

/**
 * Calls the app's own code after a run went through (its `onSuccess`, a success message of its own): what that throws
 * is reported as the page reports any error, and never turns the run that succeeded into a failure.
 */
export function afterRun<Value>(callback: () => Value): Value | undefined {
  try {
    return callback()
  } catch (error) {
    const report: unknown = Reflect.get(globalThis, "reportError")
    if (isFunction(report)) Reflect.apply(report, globalThis, [error])
    else
      setTimeout(() => {
        throw error
      })
    return undefined
  }
}
