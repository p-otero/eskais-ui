"use client"

import { NotificationBox, type NotificationFilter, type Notifications } from "@eskais/app-sdk"
import { useDataLayer, useLocalized, useNotifications } from "@eskais/app-sdk/react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NotificationList, pressed } from "@/components/ui/nav-notifications-parts"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

type NotificationsPageProps<Kind extends string> = {
  notifications: Notifications<Kind>
  /** How many it reads at a time. Default 20. */
  size?: number
  className?: string
}

const isBox = (value: unknown): value is NotificationBox =>
  value === NotificationBox.inbox || value === NotificationBox.archived

/**
 * Every notification on a page of its own: Inbox and Archived, only unread ones, one kind, and a selection to mark
 * read, archive or move back to the inbox together. `NavNotifications`' `href` links to it.
 */
function NotificationsPage<Kind extends string>({ notifications, size, className }: NotificationsPageProps<Kind>) {
  const { labels, localeCode } = useDataLayer()
  const definition = useLocalized(notifications)
  const words = labels.notificationsScreen
  const [box, setBox] = useState<NotificationBox>(NotificationBox.inbox)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [kind, setKind] = useState<Kind | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const archived = box === NotificationBox.archived
  const filter: NotificationFilter<Kind> = {
    archived,
    ...(unreadOnly ? { read: false } : {}),
    ...(kind === null ? {} : { kind: [kind] }),
  }
  const inbox = useNotifications(notifications, { filter, ...(size === undefined ? {} : { size }) })
  const chosen = inbox.rows.filter((row) => selected.has(row.id)).map((row) => row.id)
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
        <Button
          variant="outline"
          size="sm"
          disabled={(inbox.unread ?? 0) === 0}
          onClick={() => pressed(() => inbox.markAllRead())}
        >
          {words.markAllRead}
        </Button>
      </div>
      <div data-slot="notifications-page-filters" className="flex flex-wrap items-center gap-items">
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
        <Label className="pointer-coarse:min-h-(--control-height-touch)">
          <Switch checked={unreadOnly} onCheckedChange={setUnreadOnly} />
          {words.unread}
        </Label>
        <Select
          aria-label={words.kinds}
          size="sm"
          clearable={words.all}
          placeholder={words.all}
          options={definition.kinds.map((value) => ({ value, label: definition.kindLabel(value) }))}
          value={kind}
          onValueChange={(next) => {
            setKind(definition.kinds.find((known) => known === next) ?? null)
          }}
          triggerProps={{ className: "w-48" }}
        />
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
          <Button
            variant="outline"
            size="sm"
            onClick={() => afterBulk(() => (archived ? inbox.unarchive(chosen) : inbox.archive(chosen)))}
          >
            {archived ? words.unarchive : words.archive}
          </Button>
        </div>
      )}
      <NotificationList
        notifications={definition}
        inbox={inbox}
        empty={archived ? words.archivedEmpty : words.empty}
        selection={{ selected, onChange: toggle }}
      />
    </section>
  )
}

export { NotificationsPage }
export type { NotificationsPageProps }
