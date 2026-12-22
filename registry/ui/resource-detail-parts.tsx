"use client"

import { DecisionKind, FormStage, type AnyAction, type Resource } from "@eskais/app-sdk"
import { valueAt } from "@eskais/app-sdk/blocks"
import { useResourceLayer, useRowActions } from "@eskais/app-sdk/react"
import { type ActionOverrides } from "@eskais/app-sdk/blocks/react"
import { PencilIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { dateFormat, dateOf, textOf } from "@/components/ui/field-format"
import { ResourceActionButton, showNotice } from "@/components/ui/resource-actions"
import { LazyResourceActionsMenu } from "@/components/ui/resource-actions-menu-lazy"
import { OpenedAction } from "@/components/ui/resource-opened-action"
import { preloadForm } from "@/components/ui/resource-form-lazy"
import { LoadStart, lazyModule } from "@/components/ui/use-lazy-module"

// Perf: the "More actions" menu loads once the page is idle, or when a person points at, focuses or presses it.
const menuPart = lazyModule(() => import("@/components/ui/resource-actions-menu"), { start: LoadStart.idle })

type ResourceDetailActionsProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  row: T
  actions: readonly AnyAction[]
  onEdit?: ((row: T) => void) | undefined
  /** After the record is removed. */
  onRemoved: () => void
} & ActionOverrides

const buttonsShown = 3

/**
 * The app's actions, the first as the main button, then Edit and Delete. Past three, the main button, Edit and a "More
 * actions" menu with the rest, the destructive ones last. Edit is the main button while there's no action, or the first
 * can't run on this record. What can't run now is off with why.
 */
function ResourceDetailActions<T, Id, F>({
  resource: resourceProp,
  row,
  actions,
  onEdit,
  onRemoved,
  ...overrides
}: ResourceDetailActionsProps<T, Id, F>) {
  const { labels, resource } = useResourceLayer(resourceProp)
  const menu = useRowActions(resource, row, actions, {
    ...overrides,
    onEdit,
    onRemoved,
    history: false,
    notify: showNotice,
  })
  const { edit, remove } = menu
  const own = actions.flatMap((action) => menu.items.find((item) => item.id === action.id) ?? [])
  const [first] = own
  const main = first?.decision.kind === DecisionKind.allowed ? first : undefined
  const all = own.length + (edit ? 1 : 0) + (remove ? 1 : 0) <= buttonsShown
  const button = (item: (typeof own)[number]) =>
    item.entry === undefined ? null : (
      <ResourceActionButton
        key={item.id}
        action={item.entry}
        on={row}
        size="default"
        variant={item !== main ? "outline" : item.destructive ? "destructive" : "default"}
        {...overrides}
      />
    )
  return (
    <div className="flex flex-wrap items-center gap-items">
      {(all ? own : main ? [main] : []).map(button)}
      {edit ? (
        <Button variant={main ? "outline" : "default"} {...preloadForm(resource, FormStage.edit)} {...edit.props}>
          <PencilIcon />
          {edit.label}
        </Button>
      ) : null}
      {all && remove ? (
        <Button variant="outline" {...remove.props}>
          {remove.label}
        </Button>
      ) : null}
      {all ? null : (
        <LazyResourceActionsMenu
          module={menuPart}
          label={labels.moreActions}
          variant="outline"
          items={menu.items.filter((item) => item !== main && item !== edit)}
        />
      )}
      <ConfirmDialog
        tone="destructive"
        agentConfirm={menu.removal.agentConfirm}
        title={menu.removal.title}
        description={menu.removal.description}
        labels={{ confirm: menu.removal.confirmLabel, cancel: menu.removal.cancelLabel }}
        open={menu.removal.open}
        onOpenChange={menu.removal.onOpenChange}
        onConfirm={menu.removal.confirm}
      />
      <OpenedAction
        opened={menu.opened}
        on={row}
        close={menu.close}
        onSuccess={menu.done}
        onError={menu.failed}
        overrides={overrides}
      />
    </div>
  )
}

type ResourceAuditLineProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  row: T
  /** The fields the page shows already. */
  shown: readonly string[]
}

/** Who created and changed the record and when, in one quiet line. */
function ResourceAuditLine<T, Id, F>({ resource: resourceProp, row, shown }: ResourceAuditLineProps<T, Id, F>) {
  const { labels, localeCode, resource } = useResourceLayer(resourceProp)
  const { createdAt, createdBy, updatedAt, updatedBy } = resource.audit ?? {}
  const when = (value: unknown) => {
    const instant = dateOf(value)
    return instant && dateFormat(localeCode, { dateStyle: "medium", timeStyle: "short" }).format(instant)
  }
  const who = (value: unknown) => textOf(value, localeCode)
  const entries = (
    [
      [labels.audit.createdAt, createdAt, when],
      [labels.audit.createdBy, createdBy, who],
      [labels.audit.updatedAt, updatedAt, when],
      [labels.audit.updatedBy, updatedBy, who],
    ] as const
  ).flatMap(([term, key, textIn]) => {
    const value = key === undefined ? undefined : valueAt(row, key)
    return key === undefined || shown.includes(key) || value === undefined || value === null || value === ""
      ? []
      : [{ term, key, text: textIn(value) ?? who(value) }]
  })
  if (entries.length === 0) return null
  return (
    <dl
      data-slot="resource-detail-audit"
      className="flex flex-wrap gap-x-group gap-y-inline text-caption text-muted-foreground"
    >
      {entries.map(({ term, key, text }) => (
        <div key={key} className="flex gap-inline">
          <dt>{term}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  )
}

export { ResourceAuditLine, ResourceDetailActions }
