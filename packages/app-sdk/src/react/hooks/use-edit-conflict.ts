"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

import type { EditConflict } from "../../concurrency/concurrency.ts"
import type { Version } from "../../core/contracts.ts"
import type { Resource } from "../../resource/resource-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import { createEditConflictBinding } from "../edit-conflict-controller.ts"

export type UseEditConflictOptions<T> = {
  /** The server's record after Reload: reset a form to it. */
  onReload?: (row: T) => void
  /** The record a save or Save anyway wrote. */
  onSaved?: (row: T) => void
}

export type EditConflictState<T> = {
  /** A save that found a newer version, until Reload, Save anyway or `dismiss`. */
  conflict: EditConflict<T> | undefined
  isPending: boolean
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

/**
 * "This record was changed by someone else", with Reload and Save anyway, for any versioned write: a form's save, a
 * status change, a toggle. Needs the resource's `concurrency`, or a versioned service.
 */
export function useEditConflict<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options: UseEditConflictOptions<T> = {},
): EditConflictState<T> {
  const client = useQueryClient()
  const layer = useDataLayer()
  const { onReload, onSaved } = options
  const [binding] = useState(() =>
    createEditConflictBinding(resource, id, {
      client,
      session: layer.session,
      errors: layer.errors,
      audit: layer.audit,
      locale: layer.locale,
      autoStart: false,
    }),
  )
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      resource,
      id,
      session: layer.session,
      errors: layer.errors,
      audit: layer.audit,
      locale: layer.locale,
    })
  }, [binding, resource, id, layer.session, layer.errors, layer.audit, layer.locale])
  const snapshot = useSyncExternalStore(
    binding.controller.subscribe,
    binding.controller.getState,
    binding.controller.getServerState,
  )
  const save = useCallback(
    (change: Partial<T>, version?: Version) => binding.saveWith(change, version, { onSaved }),
    [binding, onSaved],
  )
  const reload = useCallback(() => binding.reloadWith({ onReload }), [binding, onReload])
  const saveAnyway = useCallback(() => binding.saveAnywayWith({ onSaved }), [binding, onSaved])
  return {
    conflict: snapshot.conflict,
    isPending: snapshot.isPending,
    save,
    hold: binding.controller.hold,
    reload,
    saveAnyway,
    dismiss: binding.controller.dismiss,
  }
}
