"use client"

import { isSharedView, type SavedView, type View, type ViewAudienceEntry, type ViewSnapshot } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import type { StandardSchemaV1 } from "@standard-schema/spec"
import { MoreHorizontalIcon } from "lucide-react"
import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { FormField } from "@/components/ui/form"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"
import { ResourceViewSelect } from "@/components/ui/resource-view-select"
import { audienceLabel, hasEntry, toggleAudience } from "@/components/ui/resource-view-sharing"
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
 * A table's presets and saved views, with "Save view" once the state has something to save and "Modified" once it moves
 * away from the applied one. A view kept on the server (`restViews`) shares from its menu with the groups
 * `sharing.audiences` offers; one a colleague shared says with whom, and only its owner (or whoever `canManage`
 * allows) renames or deletes it.
 */
function ResourceSavedViews<T, Id, F>({ view, snapshot }: ResourceSavedViewsProps<T, Id, F>) {
  const { labels, session } = useDataLayer()
  const [dialog, setDialog] = useState<{ kind: ViewDialog; view: SavedView<F> } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const context = () => ({ session })
  const currentId = snapshot.state.view
  const saved = currentId === undefined ? undefined : snapshot.views.find((entry) => entry.id === currentId)
  const modified = view.views.modified()
  const fail = (error: unknown) =>
    toast.error(labels.failed, { description: error instanceof Error ? error.message : undefined })
  const words = labels.viewSharing
  const editable = saved !== undefined && view.views.checkEdit(saved.id, { session }) === true
  const audiences = saved === undefined || saved.local === true ? [] : view.views.audiences({ session })
  const audience: readonly ViewAudienceEntry[] = saved?.audience ?? []
  const sharedWith =
    saved !== undefined && isSharedView(saved)
      ? (audience.length === 0 ? [words.everyone] : audience.map((entry) => audienceLabel(entry, words))).join(", ")
      : undefined
  const share = (entry: ViewAudienceEntry, on: boolean) => {
    if (!saved) return
    view.views.share(saved.id, toggleAudience(audience, entry, on), context()).catch(fail)
  }
  const select = (value: string) => {
    if (!saved) return
    if (value === renameValue) setDialog({ kind: ViewDialog.rename, view: saved })
    else if (value === removeValue) setDialog({ kind: ViewDialog.remove, view: saved })
    else if (value === defaultValue)
      view.views.setDefault(saved.isDefault === true ? undefined : saved.id, context()).catch(fail)
  }
  return (
    <div ref={root} data-slot="resource-saved-views" className="contents">
      {sharedWith === undefined ? null : (
        <span data-slot="resource-saved-views-audience" className="truncate text-caption text-muted-foreground">
          {words.sharedWith(sharedWith)}
        </span>
      )}
      {saved && modified && editable ? (
        <Button variant="ghost" onClick={() => view.views.update(saved.id, context()).catch(fail)}>
          {labels.saveViewChanges}
        </Button>
      ) : null}
      <FormDialog
        messages={labels.issues}
        schema={nameSchema(labels.viewName)}
        defaultValues={{ name: "" }}
        title={labels.saveView}
        trigger={view.views.unsaved() ? labels.saveView : undefined}
        triggerVariant="ghost"
        returnFocus={() =>
          root.current?.querySelector<HTMLElement>("[data-slot=dialog-trigger], [role=combobox]") ?? null
        }
        labels={{ submit: labels.save, cancel: labels.cancel }}
        onSubmit={async ({ name }) => {
          await view.views.save(name, context())
        }}
      >
        <FormField name="name" label={labels.viewName}>
          <Input autoComplete="off" />
        </FormField>
      </FormDialog>
      <ResourceViewSelect view={view} snapshot={snapshot} />
      {saved ? (
        <>
          <DropdownMenu
            onAction={(value) => {
              select(value)
            }}
          >
            <DropdownMenuTrigger variant="ghost" size="icon" aria-label={labels.viewOptions(saved.label)}>
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem value={renameValue} disabled={!editable}>
                {labels.renameView}
              </DropdownMenuItem>
              <DropdownMenuItem value={defaultValue} disabled={!editable}>
                {saved.isDefault === true ? labels.unsetDefaultView : labels.setDefaultView}
              </DropdownMenuItem>
              {audiences.length === 0 ? null : (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger disabled={!editable}>{words.share}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent aria-label={words.shareView(saved.label)}>
                    {audiences.map((entry) => {
                      const on = hasEntry(audience, entry)
                      const next = toggleAudience(audience, entry, !on)
                      return (
                        <DropdownMenuCheckboxItem
                          key={`${entry.kind}:${entry.id}`}
                          value={`${entry.kind}:${entry.id}`}
                          checked={on}
                          disabled={view.views.checkShare(saved.id, next, { session }) !== true}
                          onCheckedChange={(checked) => {
                            share(entry, checked)
                          }}
                        >
                          <DropdownMenuItemIndicator />
                          {audienceLabel(entry, words)}
                        </DropdownMenuCheckboxItem>
                      )
                    })}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem value={removeValue} destructive disabled={!editable}>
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
          labels={{ submit: labels.save, cancel: labels.cancel }}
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
          labels={{ confirm: labels.remove, cancel: labels.cancel }}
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
