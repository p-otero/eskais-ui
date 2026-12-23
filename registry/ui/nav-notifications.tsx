"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { checkAction, NotificationBox, SnoozePreset } from "@eskais/app-sdk/blocks"
import { actionLabelsOf, notificationsScreenLabelsOf } from "@eskais/app-sdk"
import { TargetKind, DecisionKind, RefusalKind } from "@eskais/app-sdk"
import {
  LiveStatus,
  NotificationAct,
  type Notification,
  type NotificationArrival,
  type Notifications,
} from "@eskais/app-sdk/live"
import { runActionNow, throwIfFailed, useLabels } from "@eskais/app-sdk/react"
import { useDataLayer, useLocalized } from "@eskais/app-sdk/react"
import { useNotifications, type NotificationsState } from "@eskais/app-sdk/live/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { BellIcon, CheckCheckIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Link } from "@/components/ui/link"
import {
  NotificationAgentAction,
  navNotifications,
  type NavNotificationsHandle,
} from "@/components/ui/nav-notifications-primitive"
import { isBox, NotificationList, presets, pressed, RemoveAllButton } from "@/components/ui/nav-notifications-parts"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { showNotice } from "@/components/ui/resource-notice"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { StatusPill } from "@/components/ui/status-pill"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

const { Root: NotificationsRoot } = createParts(navNotifications, { root: "span" })

/** What `onArrive` gets with each batch: where the page is, and the person's preferences. */
type NavNotificationsArrival = NotificationArrival & {
  /** The values of the definition's `preferences`, when it has them. */
  preferences: Readonly<Record<string, unknown>> | undefined
  /** Whether the preferences send a kind through a channel (`sound`, `native`); true without them. */
  delivers(channel: string, kind: string): boolean
}

type NavNotificationsProps<Kind extends string> = {
  /** The inbox, as `defineNotifications` made it. */
  notifications: Notifications<Kind>
  /** The page with every notification (`NotificationsPage`): a link at the popover's foot. */
  href?: string
  /** Toasts what arrives, once across the app's tabs and in the visible one; true by default. */
  toasts?: boolean
  /**
   * Each batch that arrives, once across the app's tabs and before its toasts: for a sound or a system notification.
   * Hidden tabs get them too, which show no toast.
   */
  onArrive?: (arrived: readonly Notification<Kind>[], context: NavNotificationsArrival) => void
  /** How many it reads at a time. Default 20. */
  size?: number
  className?: string
}

const BADGE_LIMIT = 99

const isPreset = (value: unknown): value is SnoozePreset => presets.some((preset) => preset === value)

function toastFor<Kind extends string>(notifications: Notifications<Kind>, notification: Notification<Kind>) {
  const title = notifications.title(notification)
  const options = { description: notifications.body(notification) }
  const tone = notifications.tone(notification)
  if (tone === Tone.success) toast.success(title, options)
  else if (tone === Tone.destructive) toast.error(title, options)
  else if (tone === Tone.warning) toast.warning(title, options)
  else toast.info(title, options)
}

function untilOf(value: unknown): string | undefined {
  if (isPreset(value)) return value
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : undefined
}

const missing = (wanted: unknown) => `there's no notification "${String(wanted)}" on show`

function useAgentHandle<Kind extends string>(
  notifications: Notifications<Kind>,
  inbox: NotificationsState<Kind>,
): NavNotificationsHandle {
  const layer = useDataLayer()
  const client = useQueryClient()
  const shown = inbox.rows
  const find = (wanted: unknown) =>
    shown.find((row) => row.id === wanted) ?? shown.find((row) => notifications.title(row) === wanted)
  const kindAction = (notification: Notification<Kind>, wanted: unknown) =>
    notifications
      .actionsFor(notification)
      .find((action) => action.id === wanted || action.in(layer.locale).labelFor(undefined) === wanted)

  return {
    refusal: actionLabelsOf(layer.locale).refusal,
    items: () =>
      shown.map((row) => {
        const title = notifications.title(row)
        return {
          value: row.id,
          label: notifications.isUnread(row) ? `${title} (${notificationsScreenLabelsOf(layer.locale).unread})` : title,
        }
      }),
    refuse(action, [wanted, extra]) {
      if (action === NotificationAgentAction.markAllRead) return undefined
      if (action === NotificationAgentAction.mute) {
        const allowed = notifications.checkMute(String(wanted))
        return allowed.kind === DecisionKind.allowed ? undefined : allowed.reason
      }
      const notification = find(wanted)
      if (!notification) return missing(wanted)
      if (action === NotificationAgentAction.open) {
        const allowed = inbox.checkOpen(notification)
        return allowed.kind === DecisionKind.allowed ? undefined : allowed.reason
      }
      const act =
        action === NotificationAgentAction.archive || action === NotificationAgentAction.snooze ? action : undefined
      const offered = act === undefined ? undefined : notifications.checkAct(act)
      if (offered !== undefined && offered.kind !== DecisionKind.allowed) return offered.reason
      if (action === NotificationAgentAction.snooze && untilOf(extra) === undefined)
        return `snooze until ${presets.join(", ")} or an ISO time`
      if (action === NotificationAgentAction.runAction) {
        const chosen = kindAction(notification, extra)
        if (!chosen) return `"${notifications.title(notification)}" has no action "${String(extra)}"`
        if (chosen.destructive || chosen.confirm !== undefined)
          return `"${chosen.id}" needs a person: press it in the notification`
        if (!notifications.targetOf(notification)) return `"${chosen.id}" has no record to run on`
      }
      return undefined
    },
    async run(action, [wanted, extra]) {
      if (action === NotificationAgentAction.markAllRead) return inbox.markAllRead()
      if (action === NotificationAgentAction.mute) return notifications.mute(String(wanted))
      const notification = find(wanted)
      if (!notification)
        throw new ActionRefusedError(action, {
          kind: DecisionKind.denied,
          code: RefusalKind.unavailable,
          reason: missing(wanted),
        })
      if (action === NotificationAgentAction.open) return inbox.open(notification)
      if (action === NotificationAgentAction.markRead) return inbox.markRead(notification.id)
      if (action === NotificationAgentAction.archive) return inbox.archive(notification.id)
      if (action === NotificationAgentAction.snooze) return inbox.snooze(notification.id, untilOf(extra) ?? "")
      const chosen = kindAction(notification, extra)
      const target = notifications.targetOf(notification)
      if (!chosen || !target)
        throw new ActionRefusedError(action, {
          kind: DecisionKind.denied,
          code: RefusalKind.unavailable,
          reason: missing(wanted),
        })
      const row: unknown = await target.resource.service.get(target.id, {
        signal: new AbortController().signal,
        session: layer.session,
      })
      const allowed = checkAction(chosen, { kind: TargetKind.row, row }, { session: layer.session })
      if (allowed.kind !== DecisionKind.allowed) throw new ActionRefusedError(action, allowed)
      const result: unknown = throwIfFailed(await runActionNow(chosen, { on: row, client, layer, notify: showNotice }))
      if (notifications.options.readOnAction !== false) await inbox.markRead(notification.id)
      return result
    },
  }
}

/**
 * A bell with the unseen count that opens the inbox: Inbox and Archived tabs, each notification with its kind's
 * actions and a menu to read, archive, snooze, mute or delete it, Mark all as read and Delete all. Opening the popover
 * marks them seen. What the backend can't do doesn't show. Agents read the notifications and open, read, archive,
 * snooze, mute or run a kind's action through the `nav-notifications` group.
 */
function NavNotifications<Kind extends string>({
  notifications,
  href,
  toasts = true,
  onArrive,
  size,
  className,
}: NavNotificationsProps<Kind>) {
  const { localeCode } = useDataLayer()
  const notificationsScreenLabels = useLabels(notificationsScreenLabelsOf)
  const definition = useLocalized(notifications)
  const words = notificationsScreenLabels
  const [open, setOpen] = useState(false)
  const [box, setBox] = useState<NotificationBox>(NotificationBox.inbox)
  const arrive = (arrived: readonly Notification<Kind>[], where: NotificationArrival) => {
    onArrive?.(arrived, {
      ...where,
      preferences: notifications.options.preferences?.getSnapshot().values,
      delivers: (channel, kind) => notifications.delivers(channel, kind),
    })
    if (!toasts || where.hidden) return
    for (const notification of arrived) if (definition.shouldToast(notification)) toastFor(definition, notification)
  }
  const inbox = useNotifications(notifications, {
    ...(size === undefined ? {} : { size }),
    ...(toasts || onArrive ? { onArrive: arrive } : {}),
    ...(onArrive ? { arriveWhileHidden: true } : {}),
  })
  const archives = inbox.supports(NotificationAct.archive)
  const archived = useNotifications(notifications, {
    filter: { archived: true },
    enabled: open && box === NotificationBox.archived && archives,
    ...(size === undefined ? {} : { size }),
  })
  const handle = useAgentHandle(definition, inbox)
  const unseen = inbox.unseen ?? 0
  const name = unseen === 0 ? definition.label : words.bell(unseen, localeCode)
  const badge =
    unseen > BADGE_LIMIT ? words.overflow(BADGE_LIMIT, localeCode) : new Intl.NumberFormat(localeCode).format(unseen)
  const shown = archives ? box : NotificationBox.inbox
  const reconnecting = inbox.liveStatus === LiveStatus.error || inbox.liveStatus === LiveStatus.connecting
  const close = () => {
    setOpen(false)
  }

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next && inbox.supports(NotificationAct.markSeen)) void pressed(() => inbox.markSeen())
        }}
      >
        <PopoverTrigger
          variant="ghost"
          size="icon"
          aria-label={name}
          data-unseen={unseen > 0 ? "" : undefined}
          className={cn("relative", className)}
        >
          <BellIcon />
          {unseen === 0 ? null : (
            <span
              aria-hidden
              data-slot="nav-notifications-badge"
              className="absolute -end-px -top-px flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-px text-caption text-primary-foreground tabular-nums"
            >
              {badge}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent className="flex w-96 max-w-(--available-width) flex-col gap-items">
          <div className="flex items-center justify-between gap-items">
            <PopoverTitle>{definition.label}</PopoverTitle>
            <div className="flex items-center gap-inline">
              <Button
                variant="ghost"
                size="icon"
                aria-label={words.markAllRead}
                disabled={(inbox.unread ?? 0) === 0}
                onClick={() => pressed(() => inbox.markAllRead())}
              >
                <CheckCheckIcon />
              </Button>
              {shown === NotificationBox.archived ? (
                <RemoveAllButton inbox={archived} box={words.archived} iconOnly />
              ) : (
                <RemoveAllButton inbox={inbox} box={words.inbox} iconOnly />
              )}
            </div>
          </div>
          {reconnecting && inbox.liveStatus !== undefined ? (
            <output className="flex">
              <StatusPill tone={Tone.warning} dot>
                {inbox.liveErrorText ?? words.reconnecting}
              </StatusPill>
            </output>
          ) : null}
          <Tabs
            value={shown}
            onValueChange={(next) => {
              if (isBox(next)) setBox(next)
            }}
            className="flex flex-col gap-items"
          >
            {archives ? (
              <TabsList aria-label={definition.label} scrollable={false}>
                <TabsTab value={NotificationBox.inbox}>{words.inbox}</TabsTab>
                <TabsTab value={NotificationBox.archived}>{words.archived}</TabsTab>
              </TabsList>
            ) : null}
            {[
              { value: NotificationBox.inbox, state: inbox, empty: words.empty },
              ...(archives ? [{ value: NotificationBox.archived, state: archived, empty: words.archivedEmpty }] : []),
            ].map((panel) => (
              <TabsPanel key={panel.value} value={panel.value}>
                <ScrollArea className="flex max-h-96 min-h-0 flex-col">
                  <ScrollAreaViewport className="h-auto min-h-0">
                    <NotificationList
                      notifications={definition}
                      inbox={panel.state}
                      empty={panel.empty}
                      onOpened={close}
                    />
                  </ScrollAreaViewport>
                  <ScrollAreaScrollbar data-agent-hidden="" />
                </ScrollArea>
              </TabsPanel>
            ))}
          </Tabs>
          {href === undefined ? null : (
            <Link href={href} variant="standalone" className="self-center text-body-sm" onClick={close}>
              {words.viewAll}
            </Link>
          )}
        </PopoverContent>
      </Popover>
      <NotificationsRoot handle={handle} aria-label={definition.label} className="sr-only" />
    </>
  )
}

export { NavNotifications }
export type { NavNotificationsArrival, NavNotificationsProps }
