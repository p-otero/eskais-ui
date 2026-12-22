"use client"

import { ResourceAction, type Resource, type View } from "@eskais/app-sdk"
import { useBulkActions, useResourceLayer } from "@eskais/app-sdk/react"
import { type ActionOverrides } from "@eskais/app-sdk/blocks/react"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import { appActions, SelectionBarVisibility, type BulkActionEntry } from "@/components/ui/resource-action-entry"
import { showNotice } from "@/components/ui/resource-notice"
import { OpenedAction, ResourceActionsMenu } from "@/components/ui/resource-actions-menu"

const buttonsShown = 3

type SelectionBarProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  rows: readonly T[]
  total: number | undefined
  /** The bulk actions, and `ResourceAction.remove` for Delete. */
  actions: readonly BulkActionEntry[]
  visibility?: SelectionBarVisibility
} & ActionOverrides

/**
 * What to do with the selected rows: how many, and the bulk actions, the destructive ones and Delete in a "More
 * actions" menu. `ResourceTable` shows it where the filters were, so the rows stay under the pointer.
 */
function ResourceSelectionBar<T, Id, F>({
  resource: resourceProp,
  view,
  rows,
  total,
  actions,
  visibility = SelectionBarVisibility.whenSelected,
  ...overrides
}: SelectionBarProps<T, Id, F>) {
  const { labels, localeCode, resource } = useResourceLayer(resourceProp)
  const bar = useBulkActions(resource, view, rows, appActions(actions), {
    ...overrides,
    total,
    remove: actions.includes(ResourceAction.remove),
    notify: showNotice,
  })
  const none = view.selection.count(total) === 0
  if (none && visibility !== SelectionBarVisibility.always) return null
  const other = resource.label(2)
  const allOnPage = rows.length > 0 && rows.every((row) => view.selection.has(resource.idKey(resource.idOf(row))))
  const byQuery = bar.allMatching
  const safe = bar.items.filter((item) => !item.destructive)
  const buttons = safe.slice(0, buttonsShown)
  const rest = [...safe.slice(buttonsShown), ...bar.items.filter((item) => item.destructive)]
  const inMenu = rest.length > 1
  const button = (item: (typeof bar.items)[number]) => (
    <Button key={item.id} variant="outline" tooltip={none ? false : undefined} {...item.props}>
      {item.label}
    </Button>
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
          ? labels.allMatchingSelected(bar.count, other, localeCode)
          : labels.selected(bar.count, localeCode)}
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
      {bar.items.length > 0 ? <span aria-hidden="true" className="h-5 w-px bg-border" /> : null}
      {buttons.map(button)}
      {inMenu && !none ? (
        <ResourceActionsMenu label={labels.moreActions} variant="outline" items={rest} />
      ) : (
        rest.map(button)
      )}
      <ConfirmDialog
        tone="destructive"
        agentConfirm={bar.removal.agentConfirm}
        title={bar.removal.title}
        description={bar.removal.description}
        labels={{ confirm: bar.removal.confirmLabel, cancel: bar.removal.cancelLabel }}
        open={bar.removal.open}
        onOpenChange={bar.removal.onOpenChange}
        onConfirm={bar.removal.confirm}
      />
      <OpenedAction
        opened={bar.opened}
        on={bar.on}
        close={bar.close}
        onSuccess={bar.done}
        onError={bar.failed}
        overrides={overrides}
      />
    </div>
  )
}

export { ResourceActionAgent, ResourceSelectionBar }
export type { SelectionBarProps }
