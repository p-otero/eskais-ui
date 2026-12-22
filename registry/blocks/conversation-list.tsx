"use client"

import { definePrimitive, isComposing } from "@ui-sdk/core"
import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { EllipsisIcon, PencilIcon, TrashIcon } from "lucide-react"

import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { List, ListItem } from "@/components/ui/list-item"
import { RelativeTime } from "@/components/ui/relative-time"
import { StatusDot } from "@/components/ui/status-pill"
import { unavailable } from "@/lib/action-refusal"
import { rejectionContent, type RejectionFallback } from "@/lib/rejection-content"
import type { Instant } from "@/lib/time"
import { cn } from "@/lib/utils"

type ConversationListItem = {
  id: string
  title: string
  /** When it last changed, shown as a relative time. */
  updatedAt: Instant
  /** The agent is working in it. */
  running?: boolean
  unread?: boolean
  /** Where it opens; without it, `onSelect` opens it. */
  href?: string
}

type ConversationListText = {
  rename: string
  delete: string
  deleteTitle: (title: string) => ReactNode
  deleteDescription?: ReactNode
  /** The button that deletes, which differs from the menu item's text, like "Delete for good". */
  deleteConfirm: string
  /** What a person approves when an agent deletes one, like "Deletes a conversation and its messages". */
  deleteAgentConfirm: string
  /** Shown under the field when renaming fails with something other than a string or a node. */
  renameError: RejectionFallback
  /** Shown while there are no conversations. */
  empty?: ReactNode
  cancel?: ReactNode
}

type ConversationListLabels = {
  /** Names a row's menu. */
  actions: (title: string) => string
  /** Names the rename field. */
  title: (title: string) => string
  running: string
  unread: string
}

const conversationListLabels: ConversationListLabels = {
  actions: (title) => `Actions for ${title}`,
  title: (title) => `Rename ${title}`,
  running: "Running",
  unread: "Unread",
}

type ConversationListProps = {
  /** Names the list, for screen readers and agents. */
  label: string
  conversations: readonly ConversationListItem[]
  current?: string
  onSelect?: (id: string) => void
  /** Saves a new title; a rejection keeps the field open with the error. */
  onRename: (id: string, title: string) => unknown
  /** Deletes one, after a confirmation. */
  onDelete: (id: string) => unknown
  text: ConversationListText
  labels?: Partial<ConversationListLabels>
  /** Pass one `useNow()` per screen. */
  now?: Instant
  locale?: string
  className?: string
}

type Rows = readonly { value: string; label: string }[]

const conversationListActions = definePrimitive({
  name: "conversation-list-actions",
  options: { rows: "value", rename: "callback" },
  state: (_options: { rows?: Rows; rename?: (id: string, title: string) => unknown }) => ({}),
  api: (context) => ({
    /** Renames a conversation by its id. */
    rename(id: unknown, title: unknown) {
      const row = context.options().rows?.find((each) => each.value === id)
      if (!row) return unavailable("rename", `has no conversation "${String(id)}"`)
      if (typeof title !== "string" || title.trim() === "") return unavailable("rename", "needs a title")
      return context.options().rename?.(row.value, title.trim())
    },
    rows: () => [...(context.options().rows ?? [])],
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["rename"], items: (api) => api.rows() },
})

const conversationListDelete = definePrimitive({
  name: "conversation-list-delete",
  options: { rows: "value", remove: "callback", confirm: "string" },
  state: (options: { rows?: Rows; remove?: (id: string) => unknown; confirm?: string }) => ({
    confirm: options.confirm,
  }),
  sync: (options) => ({ confirm: options.confirm }),
  api: (context) => ({
    /** Deletes a conversation by its id, once a person confirms. */
    remove(id: unknown) {
      const row = context.options().rows?.find((each) => each.value === id)
      if (!row) return unavailable("remove", `has no conversation "${String(id)}"`)
      return context.options().remove?.(row.value)
    },
    rows: () => [...(context.options().rows ?? [])],
  }),
  slots: (slot) => ({ root: slot({ role: "group", attrs: (state) => ({ "data-agent-confirm": state.confirm }) }) }),
  agent: { actions: ["remove"], items: (api) => api.rows() },
})

function AgentRoots({
  label,
  rows,
  rename,
  remove,
  confirm,
}: {
  label: string
  rows: Rows
  rename: (id: string, title: string) => unknown
  remove: (id: string) => unknown
  confirm: string
}) {
  const renames = usePrimitive(conversationListActions, { rows, rename })
  const deletes = usePrimitive(conversationListDelete, { rows, remove, confirm })
  return (
    <>
      {usePart(renames, "root", {}, { "aria-label": `${label}: rename`, className: "sr-only" }, "div")}
      {usePart(deletes, "root", {}, { "aria-label": `${label}: delete`, className: "sr-only" }, "div")}
    </>
  )
}

function selectOnArrival(node: HTMLInputElement | null) {
  node?.focus()
  node?.select()
}

const rowSelector = (id: string) => `[data-item-id="${CSS.escape(id)}"]`

function TitleEditor({
  item,
  label,
  error,
  onSave,
  onCancel,
}: {
  item: ConversationListItem
  label: string
  error: ReactNode
  onSave: (title: string, refocus: boolean) => void
  onCancel: (refocus: boolean) => void
}) {
  const errorId = useId()
  const done = useRef(false)
  const finish = (save: boolean, value: string, refocus: boolean) => {
    if (done.current) return
    done.current = true
    if (save && value.trim() !== "" && value.trim() !== item.title) onSave(value.trim(), refocus)
    else onCancel(refocus)
  }
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      finish(false, "", true)
    } else if (event.key === "Enter" && !isComposing(event)) {
      event.preventDefault()
      finish(true, event.currentTarget.value, true)
    }
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-inline">
      <Input
        ref={selectOnArrival}
        aria-label={label}
        aria-describedby={error === null ? undefined : errorId}
        aria-invalid={error === null ? undefined : true}
        defaultValue={item.title}
        onKeyDown={keys}
        onBlur={(event) => {
          finish(true, event.currentTarget.value, false)
        }}
        className="h-control-sm"
      />
      {error === null ? null : (
        <p id={errorId} role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

export const ConversationRowPart = { primary: "primary", menu: "menu" } as const
export type ConversationRowPart = (typeof ConversationRowPart)[keyof typeof ConversationRowPart]

/**
 * A list of conversations: title, last change, a running mark and unread, the current one marked. A row's menu renames
 * it in place or deletes it after a confirmation. No swipes or long presses: the menu is the one way, for every
 * pointer, keyboard and screen reader. Rows move with the arrows and j/k, as in any List.
 */
function ConversationList({
  label,
  conversations,
  current: currentId,
  onSelect,
  onRename,
  onDelete,
  text,
  labels: labelsProp,
  now,
  locale,
  className,
}: ConversationListProps) {
  const labels = { ...conversationListLabels, ...labelsProp }
  const [editing, setEditing] = useState<{ id: string; error: unknown } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const neighbour = useRef<string | null>(null)
  const deleted = conversations.find((item) => item.id === deleting)
  const rows = conversations.map((item) => ({ value: item.id, label: item.title }))

  const focusRow = (id: string | null, part: ConversationRowPart) => {
    const container = root.current
    if (!container) return
    const row = id === null ? null : container.querySelector(rowSelector(id))
    const target =
      part === ConversationRowPart.menu
        ? row?.querySelector<HTMLElement>("[data-slot=conversation-list-menu]")
        : row?.querySelector<HTMLElement>("[data-slot=list-item-primary]")
    const next = target ?? container
    next.focus()
  }

  // Spec: the menu stays in the row while its title is edited, so focus moves there at once, before the field goes; a
  // rename that a blur or an agent saved leaves focus where it is.
  const rename = (id: string, title: string, refocus = false) => {
    setEditing((current) => (current?.id === id ? { id, error: null } : current))
    return new Promise<unknown>((resolve) => {
      resolve(onRename(id, title))
    }).then(
      () => {
        setEditing((current) => (current?.id === id ? null : current))
        if (refocus) focusRow(id, "menu")
      },
      (error: unknown) => {
        setEditing({ id, error })
      },
    )
  }

  const askDelete = (id: string) => {
    const index = conversations.findIndex((item) => item.id === id)
    neighbour.current = conversations[index + 1]?.id ?? conversations[index - 1]?.id ?? null
    setDeleting(id)
  }

  return (
    <div
      ref={root}
      tabIndex={-1}
      data-slot="conversation-list"
      className={cn("flex min-w-0 flex-col outline-none", className)}
    >
      <AgentRoots
        label={label}
        rows={rows}
        rename={rename}
        remove={(id) => onDelete(id)}
        confirm={text.deleteAgentConfirm}
      />
      {conversations.length === 0 && text.empty !== undefined ? (
        <p className="px-inset-item py-inset-item text-body-sm text-muted-foreground">{text.empty}</p>
      ) : (
        <List
          aria-label={label}
          items={conversations}
          itemText={(item) => item.title}
          renderItem={(item) => {
            const editingThis = editing?.id === item.id
            return (
              <ListItem
                id={item.id}
                title={item.title}
                href={item.href}
                onSelect={
                  item.href === undefined && onSelect
                    ? () => {
                        onSelect(item.id)
                      }
                    : undefined
                }
                selected={item.id === currentId}
                emphasis={item.unread ? "strong" : undefined}
                className="flex-nowrap items-center pointer-coarse:min-h-(--control-height-touch)"
                titleEditor={
                  editingThis ? (
                    <TitleEditor
                      item={item}
                      label={labels.title(item.title)}
                      error={editing.error === null ? null : rejectionContent(editing.error, text.renameError)}
                      onSave={(title, refocus) => void rename(item.id, title, refocus)}
                      onCancel={(refocus) => {
                        setEditing(null)
                        if (refocus) focusRow(item.id, "menu")
                      }}
                    />
                  ) : undefined
                }
                leading={
                  <StatusDot tone="info" label={labels.unread} className={item.unread ? undefined : "invisible"} />
                }
                trailing={
                  <>
                    {item.running ? <StatusDot tone="success" pulse label={labels.running} /> : null}
                    <RelativeTime value={item.updatedAt} now={now} locale={locale} />
                  </>
                }
                actions={
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      size="icon"
                      variant="ghost"
                      aria-label={labels.actions(item.title)}
                      render={(part) => <button {...part} data-slot="conversation-list-menu" />}
                      className="size-control-sm"
                    >
                      <EllipsisIcon />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      finalFocus={() =>
                        root.current?.querySelector<HTMLElement>(
                          `${rowSelector(item.id)} [data-slot=list-item-title-editor] input`,
                        ) ??
                        root.current?.querySelector<HTMLElement>(
                          `${rowSelector(item.id)} [data-slot=conversation-list-menu]`,
                        )
                      }
                    >
                      <DropdownMenuItem
                        onSelect={() => {
                          setEditing({ id: item.id, error: null })
                        }}
                      >
                        <PencilIcon />
                        {text.rename}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        data-destructive=""
                        onSelect={() => {
                          askDelete(item.id)
                        }}
                      >
                        <TrashIcon />
                        {text.delete}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                }
              />
            )
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        onOpenChangeComplete={(open) => {
          if (open) return
          const active = root.current?.ownerDocument.activeElement
          const lost = !active || active === active.ownerDocument.body || active.closest("[role=alertdialog]")
          if (lost) focusRow(neighbour.current, "primary")
        }}
        tone="destructive"
        title={deleted ? text.deleteTitle(deleted.title) : null}
        description={text.deleteDescription}
        labels={{ confirm: text.deleteConfirm, cancel: text.cancel }}
        agentConfirm={text.deleteAgentConfirm}
        onConfirm={() => (deleting === null ? undefined : onDelete(deleting))}
      />
    </div>
  )
}

export { ConversationList, conversationListLabels }
export type { ConversationListItem, ConversationListLabels, ConversationListProps, ConversationListText }
