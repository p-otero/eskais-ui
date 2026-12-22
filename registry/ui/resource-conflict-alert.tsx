"use client"

import { conflictText, editConflictLabelsOf, type Resource } from "@eskais/app-sdk"
import { type EditConflictState, useLabels, useResourceLayer } from "@eskais/app-sdk/react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"

type ConflictAlertProps = {
  /** What changed: "This product was changed by someone else." */
  title: string
  /** What Reload does: the catalog's `editConflict.changedDescription` by default. */
  description?: string
  onReload: () => void
  /** Offers Save anyway, which overwrites the other change: agents need a person's approval for it. */
  onSaveAnyway?: () => unknown
  pending?: boolean
  className?: string
}

/**
 * A save that found a newer version, as one alert: Reload drops the edit and shows the server's record, and Save
 * anyway, when offered, sends the edit again over it.
 */
function ConflictAlert({ title, description, onReload, onSaveAnyway, pending = false, className }: ConflictAlertProps) {
  const editConflictLabels = useLabels(editConflictLabelsOf)
  const text = editConflictLabels
  return (
    <Alert tone="warning" live data-slot="conflict-alert" className={className}>
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col gap-items">
        <span>{description ?? text.changedDescription}</span>
        <span className="flex flex-wrap items-center gap-items">
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onReload}>
            {text.reload}
          </Button>
          {onSaveAnyway ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              loading={pending}
              data-agent-confirm={text.saveAnyway}
              onClick={() => void onSaveAnyway()}
            >
              {text.saveAnyway}
            </Button>
          ) : null}
        </span>
      </AlertDescription>
    </Alert>
  )
}

type ResourceConflictAlertProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  /** `useEditConflict(resource, id)`: the alert shows while it holds a conflict. */
  conflict: EditConflictState<T>
  /** Offers Save anyway; the resource's `concurrency.saveAnyway` by default. */
  saveAnyway?: boolean
  /**
   * The resource's `messages.conflict` or the backend's sentence by default, then the catalog's
   * `resources.<key>.editConflict.changed`, else `editConflict.changed` with the resource's name.
   */
  title?: string
  /** The catalog's `resources.<key>.editConflict.changedDescription`, else `editConflict.changedDescription`. */
  description?: string
  className?: string
}

/**
 * `ConflictAlert` for a record's versioned write, worded with the resource's name; `resources.<key>.editConflict` in
 * the catalog words it for one resource.
 */
function ResourceConflictAlert<T, Id, F>({
  resource: resourceProp,
  conflict,
  saveAnyway,
  title,
  description,
  className,
}: ResourceConflictAlertProps<T, Id, F>) {
  const { labels, resource, errors, locale } = useResourceLayer(resourceProp)
  const editConflictLabels = useLabels(editConflictLabelsOf, resourceProp)
  if (!conflict.conflict) return null
  const offered = saveAnyway ?? resource.options.concurrency?.saveAnyway === true
  const overwrite = () =>
    conflict.saveAnyway().catch((error: unknown) => {
      toast.error(labels.failed, { description: errors.text(errors.classify(error), locale, labels.errors) })
    })
  return (
    <ConflictAlert
      title={
        title ??
        conflictText(
          resource,
          conflict.conflict,
          { errors, locale, labels },
          editConflictLabels.changed(resource.label(1)),
        )
      }
      description={description ?? editConflictLabels.changedDescription}
      onReload={conflict.reload}
      {...(offered ? { onSaveAnyway: overwrite } : {})}
      pending={conflict.isPending}
      className={className}
    />
  )
}

export { ConflictAlert, ResourceConflictAlert }
export type { ConflictAlertProps, ResourceConflictAlertProps }
