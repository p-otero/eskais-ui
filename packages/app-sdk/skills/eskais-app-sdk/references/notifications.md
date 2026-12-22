# Notifications: an in-app inbox

`defineNotifications` is the inbox: notifications as a read-only resource, the acts that change them, their words from the catalog, where each leads and which kinds toast. `NavNotifications` is the bell, `NotificationsPage` the page. Don't write a notifications store, a polling loop, an unread counter or a toast-once-per-tab trick of your own.

## Define it once

```ts
// admin/remind.ts
import { defineAction } from "@eskais/app-sdk"

import { orders, orderStatus } from "./resources"

export const remindOrder = defineAction(orders, {
  id: "orders.remind",
  label: "Send a reminder",
  can: ({ row }) => row?.status === orderStatus.values.pending || { allowed: false, reason: "Only a pending order." },
  request: { path: "{id}/remind" },
  success: "Reminder sent.",
})
```

```tsx
// admin/notifications.tsx
import { cookiePreferences } from "@eskais/app-sdk/settings"
import {
  defineNotificationPreferences,
  defineNotifications,
  restNotifications,
  type Notification,
} from "@eskais/app-sdk/live"
import { BellRingIcon } from "lucide-react"

import { nav } from "./nav"
import { remindOrder } from "./remind"
import { orders } from "./resources"

export const NotificationKind = { orderDue: "orderDue", mention: "mention", digest: "digest" } as const

const kinds = {
  [NotificationKind.orderDue]: { tone: "warning", icon: <BellRingIcon />, actions: [remindOrder] },
  [NotificationKind.mention]: { link: (n: Notification) => `/threads/${String(n.values?.thread)}` },
  [NotificationKind.digest]: { toast: false },
}

export const notificationPreferences = defineNotificationPreferences({
  id: "notifications",
  kinds,
  channels: ["email"],
  storage: cookiePreferences({ prefix: "admin" }),
})

export const notifications = defineNotifications({
  id: "inbox",
  kinds,
  backend: restNotifications("/api/notifications"),
  nav,
  resources: [orders],
  preferences: notificationPreferences,
})
```

- A notification is `{ id, kind, at, seenAt?, readAt?, archivedAt?, snoozedUntil?, values?, title?, body?, link?, actor?, actions? }`. `link` is `{ resource, id, tab? }` for a record of a resource in `resources`, or `{ to }`.
- Words come from the catalog: `notifications.inbox.kinds.orderDue.title` = `"Order {order} is due"`, with the notification's `values` and `{actor}`. The server's `title` and `body` are the fallback.
- A kind's `actions` are `defineAction`s of the linked resource. They run on the linked record with their own checks and confirms, then mark the notification read (`readOnAction: false` doesn't).
- Seen is not read. The badge counts the unseen, and opening the bell marks them seen. Each one stays unread until it's opened or marked read.

## The bell, the page and the badge

```tsx
// admin/notifications-shell.tsx
"use client"

import type { ReactNode } from "react"

import { NavNotifications } from "@/components/ui/nav-notifications"
import { NavShell } from "@/components/ui/nav-shell"

import { nav } from "./nav"
import { notifications } from "./notifications"

export function NotificationsShell({ children }: { children: ReactNode }) {
  return (
    <NavShell nav={nav} actions={<NavNotifications notifications={notifications} href="/notifications" />}>
      {children}
    </NavShell>
  )
}
```

- `NotificationsPage` goes on `/notifications`. It has Inbox, and Archived when the backend archives. `filters={[NotificationsFilter.unread, NotificationsFilter.kind]}` (exported beside it) adds the unread switch and the kind picker, and `selection` a checkbox per notification to mark read, archive or delete several.
- `{ id: "notifications", label: "Notifications", to: "/notifications", badge: notifications.badge() }` puts the unread count on a nav item.
- `NavSettings settings={notificationPreferences}` is the preferences screen: the toasts switch, and with `channels` a table of kinds by channel with Muted last (without channels, the muted kinds as one group).
- Toasts come once across the app's tabs, in the visible one. They leave out muted kinds and kinds with `toast: false`.

For a bell of your own, use `useNotifications(notifications, { onArrive })`. It gives `rows`, `unseen`, `unread`, `liveStatus`, `supports(act)` and every act (`markSeen`, `markRead`, `markAllRead`, `archive`, `snooze`, `remove`, `removeAll`, `open`), each shown at once and put back if it fails. `onArrive` gets the unmuted arrivals, kinds without toasts included: `shouldToast` tells which toast.

## A backend that does less, sounds and system notifications

Only `markRead` is required. `markSeen`, `markUnread`, `archive`, `unarchive`, `snooze`, `remove` and `removeAll` are optional, like `ResourceService.count`:

- The bell and the page leave out what the backend lacks: no Archived tab without `archive`, no Snooze, no Delete.
- Its act rejects with why (`archive isn't available: the backend doesn't support it.`), from code, the hook and agents. `notifications.supports(act)` and `checkAct(act)` ask first.
- Without `markSeen`, nothing is ever seen: the badge and `unseen` count the unread, and opening the bell marks nothing.
- `restNotifications(base, { supports })` lists what the API has; the default is the acts before `remove` (`markSeen`, `markUnread`, `archive`, `unarchive`, `snooze`). `memoryNotifications({ supports })` stands in for a backend like yours.

Preferences with channels are a matrix of kinds by channel: `{ native: Kind[], sound: Kind[] }`, every kind on by default. `NavSettings` shows it as a table: a row per kind, a column per channel and Muted last, each box named by its kind and channel ("Mentions — Sound", or `notificationLabels.cell`; a Muted box takes the catalog's `notificationsScreen.mute`), and on a narrow screen each kind as its own group. Word it once with the catalog's `settings.<id>.fields.<channel>` and `settings.<id>.values.<kind>`. Agents press a box by its name, or call the matrix's `cells()` and `setCell(kind, column, on)` with a value or a label; Save keeps the change. `NavNotifications onArrive` gets each batch once across the app's tabs, before its toasts, hidden tabs included (which show no toast), with `hidden`, `focused`, the preferences' values and `delivers(channel, kind)`:

```tsx
// admin/alerts.tsx
"use client"

import {
  defineNotificationPreferences,
  defineNotifications,
  NotificationAct,
  restNotifications,
  type Notification as InboxNotification,
} from "@eskais/app-sdk/live"
import { localPreferences } from "@eskais/app-sdk/settings"

import { NavNotifications, type NavNotificationsArrival } from "@/components/ui/nav-notifications"
import { NavSettings } from "@/components/ui/nav-settings"

export const AlertKind = { orderDue: "orderDue", mention: "mention" } as const
export const AlertChannel = { native: "native", sound: "sound" } as const

const kinds = { [AlertKind.orderDue]: { tone: "warning" }, [AlertKind.mention]: {} }

export const alertPreferences = defineNotificationPreferences({
  id: "alerts",
  kinds,
  channels: [AlertChannel.native, AlertChannel.sound],
  storage: localPreferences(),
})

export const alerts = defineNotifications({
  id: "alerts",
  kinds,
  backend: restNotifications("/api/alerts", {
    supports: [NotificationAct.markSeen, NotificationAct.remove, NotificationAct.removeAll],
  }),
  preferences: alertPreferences,
  open: (notification, { router, path }) =>
    router?.navigate(
      notification.kind === AlertKind.orderDue
        ? `/orders?status=overdue&focus=${String(notification.values?.order)}`
        : path,
    ),
})

const chime = typeof Audio === "undefined" ? undefined : new Audio("/chime.mp3")

function deliver(arrived: readonly InboxNotification[], context: NavNotificationsArrival) {
  const away = context.hidden || !context.focused
  for (const notification of arrived) {
    if (context.delivers(AlertChannel.sound, notification.kind)) void chime?.play()
    if (away && context.delivers(AlertChannel.native, notification.kind) && Notification.permission === "granted")
      new Notification(alerts.title(notification), { body: alerts.body(notification) ?? "" })
  }
}

export function AlertsBell() {
  return <NavNotifications notifications={alerts} href="/alerts" onArrive={deliver} />
}

export function AlertSettings() {
  return (
    <NavSettings settings={alertPreferences} notificationLabels={{ cell: (kind, channel) => `${channel}: ${kind}` }} />
  )
}
```

- `open` replaces only the navigation, here to show an overdue order in its filtered list: `checkOpen` and the read still run first. It gets the `router`, the `nav` and the checked `path`, and a rejection fails the open like a failed act.
- Ask for `Notification.requestPermission()` from a press (a switch in your settings), never on load.

## The backend

Polling is the default: every 60 s, polite, and on focus (`refresh` changes it). With a stream, `restNotifications` opens `<base>/stream` through `eventSourceLive` and polls only while it reconnects.

| Request                                                           | Answer                                                                 |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `GET <base>?archived=false&read=false&kind=a&cursor=…&size=20`    | `{ "items": [Notification], "nextCursor": "…" or null }`, newest first |
| `GET <base>/count`                                                | `{ "unseen": 3, "unread": 7 }`                                         |
| `POST <base>/seen` `{ "until": iso }`                             | 204                                                                    |
| `POST <base>/read` `{ "ids": [...] }` or `{ "until": iso }`       | 204                                                                    |
| `POST <base>/unread`, `/archive`, `/unarchive` `{ "ids": [...] }` | 204                                                                    |
| `POST <base>/snooze` `{ "ids": [...], "until": iso }`             | 204                                                                    |
| `DELETE <base>` `{ "ids": [...] }`                                | 204, with `supports` listing `remove`                                  |
| `DELETE <base>` `{ "until": iso, "archived"?: true }`             | 204: every one in the box up to `until`, with `removeAll`              |
| `GET <base>/stream`                                               | server-sent `notification` (the new one) and `changed` (`{ "ids" }`)   |

- The server scopes every call to the signed-in user and leaves out the kinds they muted.
- For a Spring backend, use `springNotifications`: the list is `Page<T>` and errors are `ProblemDetail`s.
- For tests and demos, use `memoryNotifications({ rows })`. It has `push(n)` to deliver one.

In Next.js, serve the contract from `app/api/notifications/[[...path]]/route.ts`:

```ts
// app/api/notifications/[[...path]]/route.ts
import { memoryNotifications } from "@eskais/app-sdk/live"
import { notificationsHandler } from "@eskais/app-sdk/next/server"

import { getSession } from "@/admin/session"

// A store of your own keeps the same acts: memoryNotifications stands in for it here.
const notificationStore = memoryNotifications()

export const { GET, POST, DELETE } = notificationsHandler({ store: notificationStore, session: getSession })
```

- The store has the same acts as the backend, plus `stream(send, context)` for the event stream. A route whose act the store lacks answers 404.
- `eventStream(open, { signal: request.signal })` answers any route with server-sent events and a heartbeat.
- `backendProxy` passes an upstream stream through without buffering.

## Agents

The bell's `nav-notifications` group reads the notifications on show and acts on them by id or title. Each action fails with why:

- `open`: a notification with no link, or a page the session can't open.
- `markRead`, `markAllRead`, `archive`: `archive` fails when the backend lacks it.
- `snooze(n, "tomorrow")`: a preset or an ISO time; fails when the backend lacks it.
- Delete and Delete all are a person's: their confirmation carries `data-agent-confirm`, so an agent's press needs its person's yes.
- `runAction(n, "orders.remind")`: a destructive or confirmed kind action needs a person.
- `mute(kind)`: refused without preferences, or for an unknown kind.
