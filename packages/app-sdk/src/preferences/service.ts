import { ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { toServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import type { PreferencesStore } from "./stores.ts"

export type PreferencesService = {
  get(id: string, context: CallContext): Promise<unknown>
  update(id: string, patch: Record<string, unknown>, context: CallContext): Promise<unknown>
}

/** A key the service answers `not-found` for reads as `undefined`. A non-record value is written as `{ value }`. */
export function servicePreferences(
  service: PreferencesService,
  options: { context?: () => Partial<CallContext> } = {},
): PreferencesStore {
  const context = (): CallContext => ({
    signal: new AbortController().signal,
    ...options.context?.(),
  })
  return {
    async get(key) {
      try {
        return await service.get(key, context())
      } catch (error) {
        if (toServiceError(error).kind === ServiceErrorKind.notFound) return undefined
        throw error
      }
    },
    async set(key, value) {
      await service.update(key, isRecord(value) ? value : { value }, context())
    },
  }
}
