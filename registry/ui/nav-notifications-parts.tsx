"use client"

import { ActionTargetKind, SnoozePreset, type AnyAction, type Notification, type Notifications } from "@eskais/app-sdk"
import { useDataLayer, useFormat, useResource, type NotificationsState } from "@eskais/app-sdk/react"
import { BellIcon, EllipsisIcon } from "lucide-react"
import { isValidElement } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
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
          target={{ kind: ActionTargetKind.row, row }}
          onDone={() => {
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
}: Pick<RowProps<Kind>, "notifications" | "inbox" | "notification"> & { title: string }) {
  const { labels } = useDataLayer()
  const words = labels.notificationsScreen
  const id = notification.id
  const unread = notifications.isUnread(notification)
  const archived = notifications.isArchived(notification)
  const mutable = notifications.checkMute(notification.kind) === true
  return (
    <DropdownMenu>
      <DropdownMenuTrigger variant="ghost" size="icon" aria-label={words.more(title)} className="size-control-sm">
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => (unread ? inbox.markRead(id) : inbox.markUnread(id))}>
          {unread ? words.markRead : words.markUnread}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => (archived ? inbox.unarchive(id) : inbox.archive(id))}>
          {archived ? words.unarchive : words.archive}
        </DropdownMenuItem>
        {archived ? null : (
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
        )}
        {mutable ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => notifications.mute(notification.kind)}>
              {words.mute(notifications.kindLabel(notification.kind))}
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
}: RowProps<Kind>) {
  const { labels } = useDataLayer()
  const fmt = useFormat()
  const words = labels.notificationsScreen
  const title = notifications.title(notification)
  const body = notifications.body(notification)
  const unread = notifications.isUnread(notification)
  const icon = notifications.icon(notification)
  const actions = notifications.actionsFor(notification)
  const linked = notifications.pathOf(notification) !== undefined
  const allowed = linked ? inbox.checkOpen(notification) : true
  const refusal = allowed === true ? undefined : allowed.reason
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
        <RowMenu notifications={notifications} inbox={inbox} notification={notification} title={title} />
      </div>
    </li>
  )
}

type ListProps<Kind extends string> = Omit<RowProps<Kind>, "notification"> & {
  /** What it says with none to show. */
  empty: string
}

/** The rows newest first, what it says with none, and Load more while there are older ones. */
function NotificationList<Kind extends string>({ notifications, inbox, empty, selection, onOpened }: ListProps<Kind>) {
  const { labels } = useDataLayer()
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
          {labels.notificationsScreen.loadMore}
        </Button>
      ) : null}
    </div>
  )
}

export { NotificationList, NotificationRow, pressed, presets }
export type { NotificationSelection }
