import { defineController, type Controller, type ControllerScope } from "../controller/controller.ts"
import type { Decision } from "../core/decision.ts"
import { isString } from "../core/guards.ts"
import { defineDraft, type Draft, type DraftOptions, type DraftSnapshot, type StoredDraft } from "../draft/draft.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import { tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { tenantKey } from "../tenant/tenant.ts"

/** Security: each tenant keeps its own draft, so a switch never offers another tenant's unsaved values. */
export function tenantDraft<V>(options: DraftOptions, tenant: string | undefined): Draft<V> {
  const base = options.key
  const key = tenant === undefined ? base : () => tenantKey(isString(base) ? base : base(), { tenant })
  return defineDraft<V>({ ...options, key })
}

export type DraftControllerOptions = {
  session?: Session | undefined
  /** Asks before an in-app navigation through it leaves unsaved changes, as `useDraft` does with the `DataLayer`'s. */
  router?: RouterAdapter | undefined
  scope?: ControllerScope | undefined
  autoStart?: boolean | undefined
}

export type DraftActions<V> = {
  change: (values: V) => void
  save: (values: V) => Promise<void>
  flush: () => Promise<void>
  load: () => Promise<StoredDraft<V> | undefined>
  checkRestore: () => Decision
  restore: () => StoredDraft<V>
  discard: () => void
  setDirty: (dirty: boolean) => void
}

export type DraftController<V> = Controller<DraftSnapshot, DraftActions<V>> & { readonly draft: Draft<V> }

/**
 * Headless form of `useDraft`: the session's tenant keeps its own draft, it loads what a previous visit stored once
 * active, guards the router and saves on each `flushOn` event; `reset()` discards it. Loads and saves are tracked, so
 * `settled()` waits for them.
 */
export function createDraft<V>(options: DraftOptions, context: DraftControllerOptions = {}): DraftController<V> {
  const draft = tenantDraft<V>(options, tenantOf(context.session))
  const base = defineController(
    (ctx) => {
      ctx.watch(draft)
      ctx.effect(() => {
        void ctx.track(draft.load())
        return draft.attach({ router: context.router, session: context.session })
      })
      ctx.onReset(() => {
        draft.discard()
      })
      return {
        read: () => draft.getSnapshot(),
        actions: {
          change: (values: V) => {
            draft.change(values)
          },
          save: (values: V) => ctx.track(draft.save(values)),
          flush: () => ctx.track(draft.flush()),
          load: () => ctx.track(draft.load()),
          checkRestore: () => draft.checkRestore(),
          restore: () => draft.restore(),
          discard: () => {
            draft.discard()
          },
          setDirty: (dirty: boolean) => {
            draft.setDirty(dirty)
          },
        },
      }
    },
    { autoStart: context.autoStart, scope: context.scope, name: "draft", resource: undefined },
  )
  return { ...base, draft }
}
