"use client"

import {
  ActionScope,
  ActionTargetKind,
  isBulkResult,
  refusalReason,
  ResourceAction,
  SelectionKind,
  TargetKind,
  type ActionTarget,
  type AnyAction,
  type Resource,
  type Target,
  type View,
  type ViewSnapshot,
} from "@eskais/app-sdk"
import { useLocalized, useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { XIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { actionOf, formOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceActionsMenu } from "@/components/ui/resource-actions-menu"
import { toast } from "@/components/ui/toast"

const buttonsShown = 3

/** A "select all that match" target with the count the list knows, for a confirmation's `{count}`. */
function countedTarget<T>(target: ActionTarget<T>, count: number | undefined): ActionTarget<T> {
  return target.kind === ActionTargetKind.query && count !== undefined ? { ...target, count } : target
}

function removalOf<T, Id, F>(resource: Resource<T, Id, F>, selected: Target<string, Partial<F>>): Target<Id, F> {
  if (selected.kind === TargetKind.ids)
    return { kind: TargetKind.ids, ids: selected.ids.map((id) => resource.parseId(id)) }
  return {
    kind: TargetKind.query,
    filter: resource.filterOf(selected.filter),
    search: selected.search,
    except: selected.except.map((id) => resource.parseId(id)),
  }
}

function OffAction({ action: given }: { action: AnyAction }) {
  const action = useLocalized(given)
  return (
    <Button variant="outline" disabled>
      {action.labelFor(undefined)}
    </Button>
  )
}

type SelectionBarProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  snapshot: ViewSnapshot<F>
  rows: readonly T[]
  total: number | undefined
  actions: readonly ActionEntry[]
  visibility?: SelectionBarVisibility
}

const isDestructive = (entry: ActionEntry) => actionOf(entry).destructive

/**
 * When a `ResourceTable`'s selection bar shows: `whenSelected` (default) while rows are selected, or `always`, with
 * "0 selected" and its actions off while none are.
 */
const SelectionBarVisibility = { whenSelected: "whenSelected", always: "always" } as const
type SelectionBarVisibility = (typeof SelectionBarVisibility)[keyof typeof SelectionBarVisibility]

/**
 * What to do with the selected rows: how many, and the bulk actions, the destructive ones and Delete in a "More
 * actions" menu. `ResourceTable` shows it where the filters were, so the rows stay under the pointer.
 */
function ResourceSelectionBar<T, Id, F>({
  resource: resourceProp,
  view,
  snapshot,
  rows,
  total,
  actions,
  visibility = SelectionBarVisibility.whenSelected,
}: SelectionBarProps<T, Id, F>) {
  const { labels, session, localeCode, resource } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  const [removing, setRemoving] = useState(false)
  const count = view.selection.count(total)
  const none = count === 0
  if (none && visibility !== SelectionBarVisibility.always) return null
  const other = resource.label(2)
  const allOnPage = rows.length > 0 && rows.every((row) => view.selection.has(resource.idKey(resource.idOf(row))))
  const byQuery = snapshot.selection.kind === SelectionKind.query
  const canRemove = refusalReason(
    resource.check(ResourceAction.remove, undefined, { session, notAllowed: labels.notAllowed }),
  )
  const shown = count ?? total ?? 0
  const target = countedTarget(view.selection.actionTarget(rows), count)
  const bulk = actions.filter((entry) => actionOf(entry).scopes.includes(ActionScope.bulk))
  const safe = bulk.filter((entry) => !isDestructive(entry))
  const buttons = safe.slice(0, buttonsShown)
  const rest = [...safe.slice(buttonsShown), ...bulk.filter(isDestructive)]
  const removable = canRemove === undefined
  const inMenu = rest.length + (removable ? 1 : 0) > 1
  const keepFailed = (result: unknown) => {
    if (!isBulkResult(result) || result.failed.length === 0) {
      view.selection.clear()
      return
    }
    const failed = new Set(result.failed.map((entry) => entry.row))
    view.selection.select(rows.filter((row) => failed.has(row)).map((row) => resource.idKey(resource.idOf(row))))
  }
  const button = (entry: ActionEntry) =>
    none ? (
      <OffAction key={actionOf(entry).id} action={actionOf(entry)} />
    ) : (
      <ResourceActionButton
        key={actionOf(entry).id}
        action={actionOf(entry)}
        target={target}
        size="default"
        variant="outline"
        {...formOf(entry)}
        onDone={keepFailed}
      />
    )
  return (
    <div
      data-slot="resource-selection-bar"
      className="flex min-h-field-control min-w-0 flex-wrap items-center gap-items"
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label={labels.clearSelection}
        disabled={none}
        onClick={() => {
          view.selection.clear()
        }}
      >
        <XIcon />
      </Button>
      <span className="text-body font-medium tabular-nums">
        {byQuery && total !== undefined
          ? labels.allMatchingSelected(shown, other, localeCode)
          : labels.selected(shown, localeCode)}
      </span>
      {!byQuery && allOnPage && total !== undefined && total > rows.length ? (
        <Button
          variant="link"
          onClick={() => {
            view.selection.selectAllMatching()
          }}
        >
          {labels.selectAllMatching(total, other, localeCode)}
        </Button>
      ) : null}
      {bulk.length > 0 || removable ? <span aria-hidden="true" className="h-5 w-px bg-border" /> : null}
      {buttons.map(button)}
      {inMenu && !none ? (
        <ResourceActionsMenu
          label={labels.moreActions}
          variant="outline"
          actions={rest}
          target={target}
          onDone={keepFailed}
          removeLabel={labels.remove}
          onRemove={
            removable
              ? () => {
                  setRemoving(true)
                }
              : undefined
          }
        />
      ) : (
        rest.map(button)
      )}
      {removable ? (
        <ConfirmDialog
          tone="destructive"
          agentConfirm={labels.removeAgentConfirm(labels.selected(shown, localeCode))}
          title={labels.confirmRemove(labels.selected(shown, localeCode), shown)}
          description={labels.confirmRemoveDescription}
          labels={{ confirm: labels.confirmRemoveButton ?? labels.remove, cancel: labels.cancel }}
          trigger={inMenu && !none ? undefined : labels.remove}
          triggerVariant="outline"
          triggerDisabled={none}
          open={removing}
          onOpenChange={setRemoving}
          onConfirm={async () => {
            await mutations.remove(removalOf(resource, view.selection.target()))
            view.selection.clear()
            toast.success(labels.removed(shown, other, localeCode))
          }}
        />
      ) : null}
    </div>
  )
}

export { countedTarget, ResourceSelectionBar, SelectionBarVisibility }
