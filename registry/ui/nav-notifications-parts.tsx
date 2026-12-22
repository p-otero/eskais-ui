"use client"

import { DecisionKind, type AnyAction } from "@eskais/app-sdk"
import { NotificationAct, type Notification, type Notifications } from "@eskais/app-sdk/live"
import { NotificationBox, SnoozePreset } from "@eskais/app-sdk/blocks"
import { actionLabelsOf, notificationsScreenLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useFormat, useLabels, useResource } from "@eskais/app-sdk/react"
import { type NotificationsState } from "@eskais/app-sdk/live/react"
import { BellIcon, EllipsisIcon, Trash2Icon } from "lucide-react"
import { isValidElement, useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { IconTile } from "@/components/ui/list-item"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { StatusDot } from "@/components/ui/status-pill"
import { toast } from "@/components/ui/toast"
import { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

const presets = [SnoozePreset.laterToday, SnoozePreset.tomorrow, SnoozePreset.nextWeek] as const

const toneOrNeutral = (tone: string | undefined) =>
  tone === undefined ? Tone.neutral : (Object.values(Tone).find((known) => known === tone) ?? Tone.neutral)

/** Runs an act from a press: a refusal or a failure shows as a toast. */
function pressed(run: () => Promise<unknown>): Promise<void> {
  return run().then(
    () => undefined,
    (error: unknown) => {
      toast.error(error instanceof Error ? error.message : String(error))
    },
  )
}

type RemoveConfirmProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  onConfirm: () => Promise<unknown>
}

/** The confirmation before a delete, which an agent can't pass without a person's approval. */
function RemoveConfirm({ open, onOpenChange, title, onConfirm }: RemoveConfirmProps) {
  const labels = useLabels(actionLabelsOf)
  const notificationsScreenLabels = useLabels(notificationsScreenLabelsOf)
  const words = notificationsScreenLabels
  return (
    <ConfirmDialog
      tone="destructive"
      agentConfirm={words.removeWarning}
      title={title}
      description={words.removeWarning}
      labels={{ confirm: words.remove, cancel: labels.cancel }}
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await onConfirm()
      }}
    />
  )
}

type RemoveAllProps<Kind extends string> = {
  inbox: NotificationsState<Kind>
  /** The box's name, for the confirmation: "Delete everything in Archived?". */
  box: string
  /** A bin with the name in its tooltip, for a row with no room for the text. */
  iconOnly?: boolean
  className?: string
}

/** Delete all, behind a confirmation; nothing when the backend can't. */
function RemoveAllButton<Kind extends string>({ inbox, box, iconOnly = false, className }: RemoveAllProps<Kind>) {
  const notificationsScreenLabels = useLabels(notificationsScreenLabelsOf)
  const words = notificationsScreenLabels
  const [open, setOpen] = useState(false)
  if (!inbox.supports(NotificationAct.removeAll)) return null
  return (
    <>
      <Button
        variant="ghost"
        {...(iconOnly ? { size: "icon" as const, "aria-label": words.removeAll } : { size: "sm" as const })}
        disabled={inbox.rows.length === 0}
        className={className}
        onClick={() => {
          setOpen(true)
        }}
      >
        {iconOnly ? <Trash2Icon /> : words.removeAll}
      </Button>
      <RemoveConfirm
        open={open}
        onOpenChange={setOpen}
        title={words.removeAllTitle(box)}
        onConfirm={() => inbox.removeAll()}
      />
    </>
  )
}

type NotificationSelection = {
  selected: ReadonlySet<string>
  onChange: (id: string, selected: boolean) => void
}

type RowProps<Kind extends string> = {
  notifications: Notifications<Kind>
  inbox: NotificationsState<Kind>
  notification: Notification<Kind>
  /** The page's selection: a checkbox before the icon. */
  selection?: NotificationSelection
  /** After it opened one: the popover closes. */
  onOpened?: () => void
  /** Its menu's Delete: the list asks first. */
  onRemove?: (id: string) => void
}

function KindActions<Kind extends string>({
  notifications,
  inbox,
  notification,
  actions,
}: Pick<RowProps<Kind>, "notifications" | "inbox" | "notification"> & { actions: readonly AnyAction[] }) {
  const target = notifications.targetOf(notification)
  const linked = useResource(target?.resource ?? notifications.resource, target?.id)
  const row: unknown = target ? linked.row : undefined
  if (row === undefined) return null
  const readAfter = notifications.options.readOnAction !== false && notifications.isUnread(notification)
  return (
    <div data-slot="nav-notifications-actions" className="flex flex-wrap gap-items">
      {actions.map((action) => (
        <ResourceActionButton
          key={action.id}
          action={action}
          on={row}
          onSuccess={() => {
            if (readAfter) void pressed(() => inbox.markRead(notification.id))
          }}
        />
      ))}
    </div>
  )
}

function RowMenu<Kind extends string>({
  notifications,
  inbox,
  notification,
  title,
  onRemove,
}: Pick<RowProps<Kind>, "notifications" | "inbox" | "notification" | "onRemove"> & { title: string }) {
  const notificationsScreenLabels = useLabels(notificationsScreenLabelsOf)
  const words = notificationsScreenLabels
  const id = notification.id
  const unread = notifications.isUnread(notification)
  const archived = notifications.isArchived(notification)
  const has = (act: NotificationAct) => inbox.supports(act)
  const reads = unread || has(NotificationAct.markUnread)
  const files = has(archived ? NotificationAct.unarchive : NotificationAct.archive)
  const snoozes = !archived && has(NotificationAct.snooze)
  const mutable = notifications.checkMute(notification.kind).kind === DecisionKind.allowed
  const remove = has(NotificationAct.remove) ? onRemove : undefined
  if (!reads && !files && !snoozes && !mutable && !remove) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger variant="ghost" size="icon" aria-label={words.more(title)} className="size-control-sm">
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {reads ? (
          <DropdownMenuItem onSelect={() => (unread ? inbox.markRead(id) : inbox.markUnread(id))}>
            {unread ? words.markRead : words.markUnread}
          </DropdownMenuItem>
        ) : null}
        {files ? (
          <DropdownMenuItem onSelect={() => (archived ? inbox.unarchive(id) : inbox.archive(id))}>
            {archived ? words.unarchive : words.archive}
          </DropdownMenuItem>
        ) : null}
        {snoozes ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{words.snooze}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {presets.map((preset) => (
                <DropdownMenuItem key={preset} onSelect={() => inbox.snooze(id, preset)}>
                  {words[preset]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        {mutable ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => notifications.mute(notification.kind)}>
              {words.mute(notifications.kindLabel(notification.kind))}
            </DropdownMenuItem>
          </>
        ) : null}
        {remove ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onSelect={() => {
                remove(id)
              }}
            >
              {words.remove}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** One notification: its tone and icon, title, body, time, the unread dot, its kind's actions and its menu. */
function NotificationRow<Kind extends string>({
  notifications,
  inbox,
  notification,
  selection,
  onOpened,
  onRemove,
}: RowProps<Kind>) {
  const notificationsScreenLabels = useLabels(notificationsScreenLabelsOf)
  const fmt = useFormat()
  const words = notificationsScreenLabels
  const title = notifications.title(notification)
  const body = notifications.body(notification)
  const unread = notifications.isUnread(notification)
  const icon = notifications.icon(notification)
  const actions = notifications.actionsFor(notification)
  const linked = notifications.pathOf(notification) !== undefined
  const allowed = linked ? inbox.checkOpen(notification) : undefined
  const refusal = allowed === undefined || allowed.kind === DecisionKind.allowed ? undefined : allowed.reason
  return (
    <li
      data-slot="nav-notifications-item"
      data-unread={unread ? "" : undefined}
      className="flex items-start gap-items px-inset-item py-inset-item"
    >
      {selection ? (
        <Checkbox
          aria-label={title}
          checked={selection.selected.has(notification.id)}
          onCheckedChange={(on) => {
            selection.onChange(notification.id, on === true)
          }}
          className="mt-inline"
        >
          <CheckboxIndicator />
        </Checkbox>
      ) : null}
      <IconTile tone={toneOrNeutral(notifications.tone(notification))}>
        {isValidElement(icon) ? icon : <BellIcon />}
      </IconTile>
      <div className="flex min-w-0 flex-1 flex-col gap-inline">
        {linked ? (
          <Button
            variant="link"
            size="sm"
            wrap
            disabled={refusal !== undefined}
            focusableWhenDisabled={refusal !== undefined}
            tooltip={refusal}
            className={cn(
              "h-auto justify-start p-0 text-start text-body-sm text-foreground",
              unread && "font-semibold",
            )}
            onClick={() =>
              pressed(async () => {
                await inbox.open(notification)
                onOpened?.()
              })
            }
          >
            {title}
          </Button>
        ) : (
          <span className={cn("text-body-sm", unread && "font-semibold")}>{title}</span>
        )}
        {body === undefined ? null : <p className="text-caption text-muted-foreground">{body}</p>}
        <time dateTime={notification.at} className="text-caption text-muted-foreground">
          {fmt.relative(notification.at)}
        </time>
        {actions.length === 0 ? null : (
          <KindActions notifications={notifications} inbox={inbox} notification={notification} actions={actions} />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-inline">
        {unread ? <StatusDot tone={Tone.info} label={words.unread} /> : null}
        <RowMenu
          notifications={notifications}
          inbox={inbox}
          notification={notification}
          title={title}
          {...(onRemove ? { onRemove } : {})}
        />
      </div>
    </li>
  )
}

type ListProps<Kind extends string> = Omit<RowProps<Kind>, "notification"> & {
  /** What it says with none to show. */
  empty: string
}

/**
 * The rows newest first, what it says with none, and Load more while there are older ones. A row's Delete asks here,
 * so the confirmation outlives the row it takes away.
 */
function NotificationList<Kind extends string>(props: ListProps<Kind>) {
  const { localeCode } = useDataLayer()
  const notificationsScreenLabels = useLabels(notificationsScreenLabelsOf)
  const [removing, setRemoving] = useState<string | undefined>(undefined)
  const [confirming, setConfirming] = useState(false)
  const { inbox } = props
  return (
    <>
      <ListRows
        {...props}
        onRemove={(id) => {
          setRemoving(id)
          setConfirming(true)
        }}
      />
      {inbox.supports(NotificationAct.remove) ? (
        <RemoveConfirm
          open={confirming}
          onOpenChange={setConfirming}
          title={notificationsScreenLabels.removeTitle(1, localeCode)}
          onConfirm={() => (removing === undefined ? Promise.resolve() : inbox.remove(removing))}
        />
      ) : null}
    </>
  )
}

function ListRows<Kind extends string>({
  notifications,
  inbox,
  empty,
  selection,
  onOpened,
  onRemove,
}: ListProps<Kind>) {
  const notificationsScreenLabels = useLabels(notificationsScreenLabelsOf)
  if (inbox.rows.length === 0)
    return inbox.isLoading ? null : (
      <p className="px-inset-item py-inset-item text-body-sm text-muted-foreground">{empty}</p>
    )
  return (
    <div className="flex flex-col gap-items">
      <ul data-slot="nav-notifications-list" className="flex flex-col divide-y divide-border">
        {inbox.rows.map((notification) => (
          <NotificationRow
            key={notification.id}
            notifications={notifications}
            inbox={inbox}
            notification={notification}
            {...(selection ? { selection } : {})}
            {...(onOpened ? { onOpened } : {})}
            {...(onRemove ? { onRemove } : {})}
          />
        ))}
      </ul>
      {inbox.hasMore ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            inbox.loadMore()
          }}
        >
          {notificationsScreenLabels.loadMore}
        </Button>
      ) : null}
    </div>
  )
}

const isBox = (value: unknown): value is NotificationBox =>
  value === NotificationBox.inbox || value === NotificationBox.archived

export { isBox, NotificationList, NotificationRow, pressed, presets, RemoveAllButton, RemoveConfirm }
export type { NotificationSelection }
