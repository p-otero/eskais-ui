"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useState } from "react"

import { isEditConflict, type EditConflict } from "../../concurrency/concurrency.ts"
import type { Version } from "../../core/contracts.ts"
import { unavailableError } from "../../core/refusal.ts"
import type { Resource } from "../../resource/resource-types.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { resourceDetailKey } from "../keys.ts"
import { writeRow } from "../resource-cache.ts"
import { useResourceMutations } from "./use-resource.ts"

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
  const { session, labels } = useDataLayer()
  const mutations = useResourceMutations<T, Id, F>(resource)
  const [conflict, setConflict] = useState<EditConflict<T> | undefined>()
  const [pending, setPending] = useState(false)
  const { onReload, onSaved } = options

  const hold = useCallback((error: unknown) => {
    if (!isEditConflict<T>(error)) return false
    setConflict(error)
    return true
  }, [])

  const write = useCallback(
    async (change: Partial<T>, version: Version | undefined) => {
      if (id === undefined) throw unavailableError("save", labels.editConflict.noRecord)
      setPending(true)
      const saved = await mutations.update(id, change, { version }).then(
        (row): T | undefined => row,
        (error: unknown) => {
          setPending(false)
          if (hold(error)) return undefined
          throw error
        },
      )
      setPending(false)
      if (saved !== undefined) {
        setConflict(undefined)
        onSaved?.(saved)
      }
      return saved
    },
    [hold, id, labels, mutations, onSaved],
  )

  const save = useCallback(
    (change: Partial<T>, version?: Version) => {
      const cached =
        id === undefined
          ? undefined
          : client.getQueryData<T>(resourceDetailKey(resource, resource.idKey(id), sessionScope(session)))
      return write(change, version ?? (cached === undefined ? undefined : resource.versionOf(cached)))
    },
    [client, id, resource, session, write],
  )

  const reload = useCallback(() => {
    if (!conflict) return
    writeRow(client, resource, conflict.current, { own: false })
    setConflict(undefined)
    onReload?.(conflict.current)
  }, [client, conflict, onReload, resource])

  const saveAnyway = useCallback(() => {
    if (!conflict) return Promise.reject(unavailableError("saveAnyway", labels.editConflict.noConflict))
    return write(conflict.mine, resource.versionOf(conflict.current))
  }, [conflict, labels, resource, write])

  const dismiss = useCallback(() => setConflict(undefined), [])

  return { conflict, isPending: pending, save, hold, reload, saveAnyway, dismiss }
}
