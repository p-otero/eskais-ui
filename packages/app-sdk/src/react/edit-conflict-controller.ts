import type { QueryClient } from "@tanstack/query-core"

import type { Audit } from "../audit/audit.ts"
import { isEditConflict, type EditConflict } from "../concurrency/concurrency.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import type { Version } from "../core/contracts.ts"
import { unavailableError } from "../core/decision.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { editConflictLabelsOf } from "../i18n/edit-conflict-messages.ts"
import { actionLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Resource } from "../resource/resource-types.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { resourceDetailKey } from "./keys.ts"
import { writeRow } from "./resource-cache.ts"
import { updateResourceRow } from "./resource-update.ts"

export type EditConflictSnapshot<T> = {
  /** A save that found a newer version, until Reload, Save anyway or `dismiss`. */
  conflict: EditConflict<T> | undefined
  isPending: boolean
}

export type EditConflictControllerActions<T> = {
  /**
   * Updates the record with the version it was read at (the cached one by default). A newer version on the server is
   * held as `conflict` and resolves `undefined`; any other failure rejects.
   */
  save: (change: Partial<T>, version?: Version) => Promise<T | undefined>
  /** Holds the conflict a write made elsewhere rejected with; `false` for any other error. */
  hold: (error: unknown) => boolean
  /** Drops the edit and shows the server's record in every cached copy and in `onReload`. */
  reload: () => void
  /** Sends the edit again over the newer version. Rejects, saying why, without a conflict. */
  saveAnyway: () => Promise<T | undefined>
  dismiss: () => void
}

export type EditConflictControllerOptions<T> = {
  client: QueryClient
  session?: Session | undefined
  errors?: Errors | undefined
  audit?: Audit | undefined
  /** Default the app's language. */
  locale?: Locale | undefined
  /** The server's record after Reload: reset a form to it. */
  onReload?: ((row: T) => void) | undefined
  /** The record a save or Save anyway wrote. */
  onSaved?: ((row: T) => void) | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type EditConflictController<T> = Controller<EditConflictSnapshot<T>, EditConflictControllerActions<T>> &
  EditConflictControllerActions<T> & {
    readonly resourceKey: string
  }

export type EditConflictCallOptions<T> = {
  onReload?: ((row: T) => void) | undefined
  onSaved?: ((row: T) => void) | undefined
}

export type EditConflictBindingInputs<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id | undefined
  session: Session | undefined
  errors: Errors
  audit: Audit | undefined
  locale: Locale
}

export type EditConflictBinding<T, Id, F> = {
  controller: EditConflictController<T>
  sync: (inputs: EditConflictBindingInputs<T, Id, F>) => void
  saveWith: (change: Partial<T>, version?: Version, callOptions?: EditConflictCallOptions<T>) => Promise<T | undefined>
  reloadWith: (callOptions?: EditConflictCallOptions<T>) => void
  saveAnywayWith: (callOptions?: EditConflictCallOptions<T>) => Promise<T | undefined>
}

const idleState: EditConflictSnapshot<never> = { conflict: undefined, isPending: false }

function sameSnapshot<T>(a: EditConflictSnapshot<T>, b: EditConflictSnapshot<T>): boolean {
  return Object.is(a.conflict, b.conflict) && a.isPending === b.isPending
}

export function createEditConflictBinding<T, Id, F>(
  initialResource: Resource<T, Id, F>,
  initialId: Id | undefined,
  options: EditConflictControllerOptions<T>,
): EditConflictBinding<T, Id, F> {
  const { client } = options
  let resource = initialResource
  let id = initialId
  let session = options.session
  let errors = options.errors ?? defineErrors()
  let audit = options.audit
  let locale = options.locale ?? appLocale.get()
  const defaultOnReload = options.onReload
  const defaultOnSaved = options.onSaved

  let ctrlCtx: ControllerContext | undefined
  let saveImpl:
    | ((change: Partial<T>, version?: Version, callOptions?: EditConflictCallOptions<T>) => Promise<T | undefined>)
    | undefined
  let reloadImpl: ((callOptions?: EditConflictCallOptions<T>) => void) | undefined
  let saveAnywayImpl: ((callOptions?: EditConflictCallOptions<T>) => Promise<T | undefined>) | undefined

  const base = defineController<EditConflictSnapshot<T>, EditConflictControllerActions<T>>(
    (ctx) => {
      ctrlCtx = ctx
      const state = ctx.state<EditConflictSnapshot<T>>(idleState)

      const hold = (error: unknown): boolean => {
        if (!isEditConflict<T>(error)) return false
        state.set({ conflict: error, isPending: false })
        return true
      }

      const writeWith = (
        change: Partial<T>,
        version: Version | undefined,
        callOptions?: EditConflictCallOptions<T>,
      ): Promise<T | undefined> => {
        if (id === undefined) return Promise.reject(unavailableError("save", editConflictLabelsOf(locale).noRecord))
        const targetId = id
        const targetResource = resource
        const onSaved = callOptions?.onSaved ?? defaultOnSaved
        state.set({ ...state.get(), isPending: true })
        return ctx.track(
          updateResourceRow(
            targetResource,
            { client, session, errors, audit, labels: actionLabelsOf(locale) },
            targetId,
            change,
            {
              version,
            },
          ).then(
            (saved) => {
              state.set({ conflict: undefined, isPending: false })
              onSaved?.(saved)
              return saved
            },
            (error: unknown) => {
              if (hold(error)) return undefined
              state.set({ ...state.get(), isPending: false })
              throw error
            },
          ),
        )
      }

      const saveWith = (
        change: Partial<T>,
        version?: Version,
        callOptions?: EditConflictCallOptions<T>,
      ): Promise<T | undefined> => {
        const cached =
          id === undefined
            ? undefined
            : client.getQueryData<T>(resourceDetailKey(resource, resource.idKey(id), sessionScope(session)))
        return writeWith(
          change,
          version ?? (cached === undefined ? undefined : resource.versionOf(cached)),
          callOptions,
        )
      }

      const reloadWith = (callOptions?: EditConflictCallOptions<T>): void => {
        const current = state.get().conflict
        if (!current) return
        writeRow(client, resource, current.current, { own: false })
        state.set({ conflict: undefined, isPending: false })
        const onReload = callOptions?.onReload ?? defaultOnReload
        onReload?.(current.current)
      }

      const saveAnywayWith = (callOptions?: EditConflictCallOptions<T>): Promise<T | undefined> => {
        const current = state.get().conflict
        if (!current) return Promise.reject(unavailableError("saveAnyway", editConflictLabelsOf(locale).noConflict))
        return writeWith(current.mine, resource.versionOf(current.current), callOptions)
      }

      saveImpl = saveWith
      reloadImpl = reloadWith
      saveAnywayImpl = saveAnywayWith

      const save = (change: Partial<T>, version?: Version) => saveWith(change, version)
      const reload = () => reloadWith()
      const saveAnyway = () => saveAnywayWith()
      const dismiss = () => state.set({ ...state.get(), conflict: undefined })

      return {
        read: () => state.get(),
        actions: { save, hold, reload, saveAnyway, dismiss },
      }
    },
    {
      autoStart: options.autoStart,
      equal: sameSnapshot,
      scope: options.scope,
      name: "editConflict",
      resource: initialResource.key,
    },
  )

  function sync(inputs: EditConflictBindingInputs<T, Id, F>): void {
    const unchanged =
      inputs.resource === resource &&
      Object.is(inputs.id, id) &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.audit === audit &&
      inputs.locale === locale
    if (unchanged) return
    resource = inputs.resource
    id = inputs.id
    session = inputs.session
    errors = inputs.errors
    audit = inputs.audit
    locale = inputs.locale
    ctrlCtx?.notify()
  }

  const controller: EditConflictController<T> = {
    ...base,
    save: base.actions.save,
    hold: base.actions.hold,
    reload: base.actions.reload,
    saveAnyway: base.actions.saveAnyway,
    dismiss: base.actions.dismiss,
    get resourceKey() {
      return resource.key
    },
  }

  return {
    controller,
    sync,
    saveWith: (change, version, callOptions) => saveImpl!(change, version, callOptions),
    reloadWith: (callOptions) => reloadImpl!(callOptions),
    saveAnywayWith: (callOptions) => saveAnywayImpl!(callOptions),
  }
}

/**
 * Headless controller for versioned edit conflicts built on `defineController`: detects concurrent server updates,
 * holds the `EditConflict`, reloads the server record into the shared cache, or forces `saveAnyway()`, with
 * `settled()` and `reset()` and no React dependency. `useEditConflict` is a thin React binding over the same
 * controller.
 */
export function createEditConflict<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options: EditConflictControllerOptions<T>,
): EditConflictController<T> {
  return createEditConflictBinding(resource, id, options).controller
}
