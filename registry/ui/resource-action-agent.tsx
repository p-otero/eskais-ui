"use client"

import {
  actionFields,
  ActionTargetKind,
  amountsSchema,
  AppActionRefusedError,
  changeRecords,
  ChangeSide,
  failedError,
  historyWords,
  isRefusal,
  issueText,
  refusalReason,
  shownRecord,
  storedValues,
  unavailableError,
  validate,
  type ActionPreview,
  type AnyAction,
  type AnyResource,
  type ActionTarget,
  type Session,
} from "@eskais/app-sdk"
import { useAction, useAgentSession, useDataLayer, useLocalized } from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo } from "react"

import { cachedRecord } from "@/components/ui/resource-change-rows"
import { resourceAction, type ResourceActionHandle } from "@/components/ui/resource-primitive"
import {
  actionTargetProblem,
  resolveActionTarget,
  type ActionTargetContext,
} from "@/components/ui/resource-action-target"
import { isRecord } from "@/lib/narrow"

async function storedInput(
  action: AnyAction,
  target: ActionTarget<unknown>,
  input: unknown,
  session: Session | undefined,
) {
  if (!isRecord(input)) return input
  const row = target.kind === ActionTargetKind.row ? target.row : undefined
  const fields = actionFields(action, { row, session })
  const stored = storedValues(fields, input)
  const { issues } = await validate(amountsSchema(undefined, fields, { locale: action.locale }), stored)
  if (issues !== undefined) throw new Error(`${action.id} isn't valid: ${issueText(issues)}`)
  return stored
}

function shownResult(resource: AnyResource | undefined, result: unknown): unknown {
  if (!resource) return result
  if (Array.isArray(result)) return result.map((row: unknown) => shownResult(resource, row))
  return isRecord(result) ? shownRecord(resource, result) : result
}

function shownPreview(client: QueryClient, resource: AnyResource | undefined, preview: ActionPreview): ActionPreview {
  if (!resource || !preview.records) return preview
  const words = historyWords(resource)
  return {
    ...preview,
    records: preview.records.map((record) => {
      const changes = record.changes ?? []
      const sides = changeRecords(changes, record.record ?? cachedRecord(client, resource, record.id))
      return {
        ...record,
        ...(record.record === undefined ? {} : { record: shownResult(resource, record.record) }),
        changes: changes.map((change) => ({
          ...change,
          before: words.shown({ ...change, hidden: false }, ChangeSide.before, sides),
          after: words.shown({ ...change, hidden: false }, ChangeSide.after, sides),
        })),
      }
    }),
  }
}

const { Root: ActionRoot } = createParts(resourceAction, { root: "span" })

type ActionAgentProps = {
  action: AnyAction
  resource: AnyResource | undefined
  selection?: () => ActionTarget<unknown>
}

/**
 * The action for agents: `run({ target, input })` and `preview` take `{ id }`, `{ ids }`, `"selection"` or nothing, as
 * the `DataLayer`'s agent for the person, its grant and the app's approval rules applied. It checks `can` on every row,
 * and a destructive one needs a person. Amounts in minor units are given and read as people see them.
 */
function ResourceActionAgent({ action: actionProp, resource, selection }: ActionAgentProps) {
  const { labels, errors, locale } = useDataLayer()
  const session = useAgentSession()
  const action = useLocalized(actionProp)
  const client = useQueryClient()
  const state = useAction(action)
  const handle = useMemo<ResourceActionHandle>(() => {
    const targeting: ActionTargetContext = {
      action,
      resource,
      selection,
      client,
      layer: { session, errors, labels, locale },
    }
    return {
      refusal: labels.refusal,
      gate: (raw) =>
        actionTargetProblem(raw, targeting) ??
        refusalReason(action.check({ kind: ActionTargetKind.none }, { session, notAllowed: labels.notAllowed })),
      async run(raw, input) {
        const target = await resolveActionTarget(raw, targeting)
        const allowed = action.check(target, { session, notAllowed: labels.notAllowed })
        if (isRefusal(allowed)) throw unavailableError(action.id, allowed.reason, labels.refusal)
        const stored = await storedInput(action, target, input, session)
        try {
          const result: unknown = await state.run(stored, { target, session })
          return shownResult(resource, result)
        } catch (error) {
          if (error instanceof AppActionRefusedError) throw error
          const failure = errors.classify(error)
          if (failure.cause instanceof AppActionRefusedError) throw failure.cause
          throw failedError(action.id, `${errors.text(failure, locale, labels.errors)} (${failure.reason})`, error)
        }
      },
      previews: action.previews,
      async preview(raw, input) {
        const target = await resolveActionTarget(raw, targeting)
        const parsed: unknown = await action.parseInput(await storedInput(action, target, input, session))
        return shownPreview(client, resource, await action.preview(target, parsed, { session }))
      },
    }
  }, [action, resource, selection, client, session, labels, state, errors, locale])
  return (
    <ActionRoot
      handle={handle}
      actionId={action.id}
      aria-label={action.id}
      className="sr-only"
      {...(action.destructive ? { "data-agent-confirm": action.confirm?.description ?? action.label } : {})}
    />
  )
}

export { ResourceActionAgent }
