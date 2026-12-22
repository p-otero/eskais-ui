"use client"

import { DecisionKind, type SavedView, type View, type ViewAudienceEntry, type ViewSnapshot } from "@eskais/app-sdk"
import { isSharedView } from "@eskais/app-sdk/blocks"
import { dataLabelsOf, viewLabelsOf, viewSharingLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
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
import { LazyPart } from "@/components/ui/lazy-part"
import { ResourceViewSelect } from "@/components/ui/resource-view-select"
import { audienceLabel, hasEntry, toggleAudience } from "@/components/ui/resource-view-sharing"
import { toast } from "@/components/ui/toast"
import { lazyModule } from "@/components/ui/use-lazy-module"

const nameDialog = lazyModule(() => import("@/components/ui/resource-view-name-dialog"))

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
  const { session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const viewLabels = useLabels(viewLabelsOf)
  const viewSharingLabels = useLabels(viewSharingLabelsOf)
  const [dialog, setDialog] = useState<{ kind: ViewDialog; view: SavedView<F> } | null>(null)
  const [saving, setSaving] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const context = () => ({ session })
  const currentId = snapshot.state.view
  const saved = currentId === undefined ? undefined : snapshot.views.find((entry) => entry.id === currentId)
  const modified = view.views.modified()
  const fail = (error: unknown) =>
    toast.error(labels.failed, { description: error instanceof Error ? error.message : undefined })
  const words = viewSharingLabels
  const editable = saved !== undefined && view.views.checkEdit(saved.id, { session }).kind === DecisionKind.allowed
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
  const saveTrigger = view.views.unsaved() ? viewLabels.saveView : undefined
  return (
    <div ref={root} data-slot="resource-saved-views" className="contents">
      {sharedWith === undefined ? null : (
        <span data-slot="resource-saved-views-audience" className="truncate text-caption text-muted-foreground">
          {words.sharedWith(sharedWith)}
        </span>
      )}
      {saved && modified && editable ? (
        <Button variant="ghost" onClick={() => view.views.update(saved.id, context()).catch(fail)}>
          {viewLabels.saveViewChanges}
        </Button>
      ) : null}
      <LazyPart module={nameDialog} trigger={saveTrigger} triggerVariant="ghost" open={saving} onOpenChange={setSaving}>
        {({ ViewNameDialog }, opened) => (
          <ViewNameDialog
            {...opened}
            title={viewLabels.saveView}
            trigger={saveTrigger}
            returnFocus={() =>
              root.current?.querySelector<HTMLElement>("[data-slot=dialog-trigger], [role=combobox]") ?? null
            }
            onSave={(name) => view.views.save(name, context())}
          />
        )}
      </LazyPart>
      <ResourceViewSelect view={view} snapshot={snapshot} />
      {saved ? (
        <>
          <DropdownMenu
            onAction={(value) => {
              select(value)
            }}
          >
            <DropdownMenuTrigger variant="ghost" size="icon" aria-label={viewLabels.viewOptions(saved.label)}>
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem value={renameValue} disabled={!editable}>
                {viewLabels.renameView}
              </DropdownMenuItem>
              <DropdownMenuItem value={defaultValue} disabled={!editable}>
                {saved.isDefault === true ? viewLabels.unsetDefaultView : viewLabels.setDefaultView}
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
                          disabled={view.views.checkShare(saved.id, next, { session }).kind !== DecisionKind.allowed}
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
        <LazyPart
          key={dialog.view.id}
          module={nameDialog}
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null)
          }}
        >
          {({ ViewNameDialog }, opened) => (
            <ViewNameDialog
              {...opened}
              title={viewLabels.renameView}
              name={dialog.view.label}
              onSave={(name) => view.views.rename(dialog.view.id, name, context())}
            />
          )}
        </LazyPart>
      ) : null}
      {dialog?.kind === ViewDialog.remove ? (
        <ConfirmDialog
          tone="destructive"
          agentConfirm={viewLabels.removeView(dialog.view.label)}
          title={viewLabels.confirmRemoveView(dialog.view.label)}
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
