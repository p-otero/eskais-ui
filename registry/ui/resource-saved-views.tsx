"use client"

import type { SavedView, View, ViewSnapshot } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import type { StandardSchemaV1 } from "@standard-schema/spec"
import { MoreHorizontalIcon } from "lucide-react"
import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { FormField } from "@/components/ui/form"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { toast } from "@/components/ui/toast"

type ViewNameValues = { name: string }

function nameSchema(message: string): StandardSchemaV1<ViewNameValues> {
  return {
    "~standard": {
      version: 1,
      vendor: "resource-saved-views",
      validate(value) {
        const name = typeof value === "object" && value !== null && "name" in value ? String(value.name).trim() : ""
        return name === "" ? { issues: [{ message, path: ["name"] }] } : { value: { name } }
      },
    },
  }
}

const allViews = "$all"
const renameValue = "$rename"
const defaultValue = "$default"
const removeValue = "$remove"

const ViewDialog = { rename: "rename", remove: "remove" } as const
type ViewDialog = (typeof ViewDialog)[keyof typeof ViewDialog]

type ResourceSavedViewsProps<T, Id, F> = {
  view: View<T, F, Id>
  snapshot: ViewSnapshot<F>
}

/**
 * The saved views of a table: a picker with presets and saved views (the default and the ones kept only in this
 * browser say so), "Modified" when the state moved away from the applied view, Save changes, Save view, and a menu
 * to rename, make default or delete the applied one.
 */
function ResourceSavedViews<T, Id, F>({ view, snapshot }: ResourceSavedViewsProps<T, Id, F>) {
  const { labels, session } = useDataLayer()
  const [dialog, setDialog] = useState<{ kind: ViewDialog; view: SavedView<F> } | null>(null)
  const context = () => ({ signal: new AbortController().signal, session })
  const other = view.resource.label(2)
  const currentId = snapshot.state.view
  const saved = currentId === undefined ? undefined : snapshot.views.find((entry) => entry.id === currentId)
  const modified = view.views.modified()
  const fail = (error: unknown) =>
    toast.error(labels.failed, { description: error instanceof Error ? error.message : undefined })
  const options = [
    { value: allViews, label: labels.allRows },
    ...view.presets.map((preset) => ({ value: preset.id, label: preset.label })),
    ...snapshot.views.map((entry) => {
      const notes = [
        ...(entry.isDefault === true ? [labels.defaultView] : []),
        ...(entry.local === true ? [labels.onlyThisBrowser] : []),
      ]
      return { value: entry.id, label: entry.label, ...(notes.length > 0 ? { description: notes.join(" · ") } : {}) }
    }),
  ]
  const select = (value: string) => {
    if (!saved) return
    if (value === renameValue) setDialog({ kind: ViewDialog.rename, view: saved })
    else if (value === removeValue) setDialog({ kind: ViewDialog.remove, view: saved })
    else if (value === defaultValue)
      view.views.setDefault(saved.isDefault === true ? undefined : saved.id, context()).catch(fail)
  }
  return (
    <div data-slot="resource-saved-views" className="flex flex-wrap items-center gap-items">
      <Select
        aria-label={labels.views(other)}
        size="sm"
        options={options}
        value={currentId ?? allViews}
        onValueChange={(id) => {
          if (id === allViews || id === null) view.setState({ filter: {}, search: "", view: undefined })
          else view.views.apply(id)
        }}
        triggerProps={{ className: "w-auto min-w-40" }}
      />
      {modified ? (
        <Badge variant="outline" data-slot="resource-view-modified">
          {labels.viewModified}
        </Badge>
      ) : null}
      {saved && modified ? (
        <Button variant="outline" size="sm" onClick={() => view.views.update(saved.id, context()).catch(fail)}>
          {labels.saveViewChanges}
        </Button>
      ) : null}
      <FormDialog
        messages={labels.issues}
        schema={nameSchema(labels.viewName)}
        defaultValues={{ name: "" }}
        title={labels.saveView}
        trigger={labels.saveView}
        triggerVariant="outline"
        submitLabel={labels.save}
        cancelLabel={labels.cancel}
        onSubmit={async ({ name }) => {
          await view.views.save(name, context())
        }}
      >
        <FormField name="name" label={labels.viewName}>
          <Input autoComplete="off" />
        </FormField>
      </FormDialog>
      {saved ? (
        <>
          <DropdownMenu onAction={(value) => select(String(value))}>
            <DropdownMenuTrigger variant="ghost" size="icon" aria-label={labels.viewOptions(saved.label)}>
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem value={renameValue}>{labels.renameView}</DropdownMenuItem>
              <DropdownMenuItem value={defaultValue}>
                {saved.isDefault === true ? labels.unsetDefaultView : labels.setDefaultView}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem value={removeValue} destructive>
                {labels.remove}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : null}
      {dialog?.kind === ViewDialog.rename ? (
        <FormDialog
          messages={labels.issues}
          key={dialog.view.id}
          schema={nameSchema(labels.viewName)}
          defaultValues={{ name: dialog.view.label }}
          title={labels.renameView}
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null)
          }}
          submitLabel={labels.save}
          cancelLabel={labels.cancel}
          onSubmit={async ({ name }) => {
            await view.views.rename(dialog.view.id, name, context())
          }}
        >
          <FormField name="name" label={labels.viewName}>
            <Input autoComplete="off" />
          </FormField>
        </FormDialog>
      ) : null}
      {dialog?.kind === ViewDialog.remove ? (
        <ConfirmDialog
          tone="destructive"
          agentConfirm={labels.removeView(dialog.view.label)}
          title={labels.confirmRemoveView(dialog.view.label)}
          confirmLabel={labels.remove}
          labels={{ cancel: labels.cancel }}
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null)
          }}
          onConfirm={async () => {
            await view.views.remove(dialog.view.id, context())
          }}
        />
      ) : null}
    </div>
  )
}

export { ResourceSavedViews }
export type { ResourceSavedViewsProps }
