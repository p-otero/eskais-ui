"use client"

import { NotificationAct, type NotificationFilter, type Notifications } from "@eskais/app-sdk/live"
import { NotificationBox } from "@eskais/app-sdk/blocks"
import { notificationsScreenLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels, useLocalized } from "@eskais/app-sdk/react"
import { useNotifications } from "@eskais/app-sdk/live/react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  isBox,
  NotificationList,
  pressed,
  RemoveAllButton,
  RemoveConfirm,
} from "@/components/ui/nav-notifications-parts"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

/** What the page's list can be narrowed by: only the unread ones, or one kind. */
const NotificationsFilter = { unread: "unread", kind: "kind" } as const
type NotificationsFilter = (typeof NotificationsFilter)[keyof typeof NotificationsFilter]

const noFilters: readonly NotificationsFilter[] = []

type NotificationsPageProps<Kind extends string> = {
  notifications: Notifications<Kind>
  /** How many it reads at a time. Default 20. */
  size?: number
  /** The filters above the list: `[NotificationsFilter.unread, NotificationsFilter.kind]`. Default none. */
  filters?: readonly NotificationsFilter[]
  /** A checkbox per notification, to mark read, archive, move back to the inbox or delete several. Default false. */
  selection?: boolean
  className?: string
}

/**
 * Every notification on a page of its own, in Inbox and Archived when the backend archives. `filters` narrow it and
 * `selection` acts on several at once, each once declared. What the backend can't do doesn't show.
 * `NavNotifications`' `href` links to it.
 */
function NotificationsPage<Kind extends string>({
  notifications,
  size,
  filters = noFilters,
  selection = false,
  className,
}: NotificationsPageProps<Kind>) {
  const { localeCode } = useDataLayer()
  const labels = useLabels(notificationsScreenLabelsOf)
  const definition = useLocalized(notifications)
  const words = labels
  const [box, setBox] = useState<NotificationBox>(NotificationBox.inbox)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [kind, setKind] = useState<Kind | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [removing, setRemoving] = useState<readonly string[]>([])
  const [confirming, setConfirming] = useState(false)
  const archived = box === NotificationBox.archived
  const filter: NotificationFilter<Kind> = {
    archived,
    ...(unreadOnly ? { read: false } : {}),
    ...(kind === null ? {} : { kind: [kind] }),
  }
  const inbox = useNotifications(notifications, { filter, ...(size === undefined ? {} : { size }) })
  const chosen = inbox.rows.filter((row) => selected.has(row.id)).map((row) => row.id)
  const has = (act: NotificationAct) => inbox.supports(act)
  const archives = has(NotificationAct.archive)
  const files = has(archived ? NotificationAct.unarchive : NotificationAct.archive)
  const toggle = (id: string, on: boolean) => {
    setSelected((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }
  const afterBulk = (run: () => Promise<unknown>) =>
    pressed(async () => {
      await run()
      setSelected(new Set())
    })

  return (
    <section
      data-slot="notifications-page"
      aria-label={definition.label}
      className={cn("flex flex-col gap-group", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-items">
        <h1 className="text-display-sm tracking-tight">{definition.label}</h1>
        <div className="flex flex-wrap items-center gap-items">
          <Button
            variant="outline"
            size="sm"
            disabled={(inbox.unread ?? 0) === 0}
            onClick={() => pressed(() => inbox.markAllRead())}
          >
            {words.markAllRead}
          </Button>
          <RemoveAllButton inbox={inbox} box={archived ? words.archived : words.inbox} />
        </div>
      </div>
      <div data-slot="notifications-page-filters" className="flex flex-wrap items-center gap-items empty:hidden">
        {archives ? (
          <SegmentedControl
            aria-label={definition.label}
            value={box}
            onValueChange={(next, details) => {
              if (isBox(next)) {
                setBox(next)
                setSelected(new Set())
              } else details.cancel()
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value={NotificationBox.inbox}>{words.inbox}</SegmentedControlItem>
            <SegmentedControlItem value={NotificationBox.archived}>{words.archived}</SegmentedControlItem>
          </SegmentedControl>
        ) : null}
        {filters.includes(NotificationsFilter.unread) ? (
          <Label className="pointer-coarse:min-h-(--control-height-touch)">
            <Switch checked={unreadOnly} onCheckedChange={setUnreadOnly} />
            {words.unread}
          </Label>
        ) : null}
        {filters.includes(NotificationsFilter.kind) ? (
          <Select
            aria-label={words.kinds}
            size="sm"
            emptyOption={words.all}
            placeholder={words.all}
            options={definition.kinds.map((value) => ({ value, label: definition.kindLabel(value) }))}
            value={kind}
            onValueChange={(next) => {
              setKind(definition.kinds.find((known) => known === next) ?? null)
            }}
            triggerProps={{ className: "w-48" }}
          />
        ) : null}
      </div>
      {chosen.length === 0 ? null : (
        <div
          data-slot="notifications-page-bulk"
          role="toolbar"
          aria-label={words.selected(chosen.length, localeCode)}
          className="flex flex-wrap items-center gap-items"
        >
          <span className="text-body-sm text-muted-foreground">{words.selected(chosen.length, localeCode)}</span>
          <Button variant="outline" size="sm" onClick={() => afterBulk(() => inbox.markRead(chosen))}>
            {words.markRead}
          </Button>
          {files ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => afterBulk(() => (archived ? inbox.unarchive(chosen) : inbox.archive(chosen)))}
            >
              {archived ? words.unarchive : words.archive}
            </Button>
          ) : null}
          {has(NotificationAct.remove) ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRemoving(chosen)
                setConfirming(true)
              }}
            >
              {words.remove}
            </Button>
          ) : null}
        </div>
      )}
      {has(NotificationAct.remove) ? (
        <RemoveConfirm
          open={confirming}
          onOpenChange={setConfirming}
          title={words.removeTitle(removing.length, localeCode)}
          onConfirm={async () => {
            await inbox.remove(removing)
            setSelected(new Set())
          }}
        />
      ) : null}
      <NotificationList
        notifications={definition}
        inbox={inbox}
        empty={archived ? words.archivedEmpty : words.empty}
        {...(selection ? { selection: { selected, onChange: toggle } } : {})}
      />
    </section>
  )
}

export { NotificationsFilter, NotificationsPage }
export type { NotificationsPageProps }
