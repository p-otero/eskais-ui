import { defineNotifications, memoryNotifications } from "@eskais/app-sdk/live"
import { SendIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { NavNotifications } from "@/components/ui/nav-notifications"

import { Backoffice, blockCustomer, customers } from "./app-sdk-backoffice"

const NotificationKind = { signup: "signup", mention: "mention", digest: "digest" } as const

const backend = memoryNotifications({
  rows: [
    {
      id: "welcome",
      kind: NotificationKind.digest,
      at: "2026-12-01T08:00:00.000Z",
      title: "Your weekly summary is ready",
      body: "12 new customers, 3 blocked.",
      seenAt: "2026-12-01T09:00:00.000Z",
      readAt: "2026-12-01T09:00:00.000Z",
    },
    {
      id: "mention",
      kind: NotificationKind.mention,
      at: "2026-12-02T10:30:00.000Z",
      title: "Lucía mentioned you on Customer 2",
      link: { resource: "customers", id: 2 },
    },
    {
      id: "signup",
      kind: NotificationKind.signup,
      at: "2026-12-03T16:45:00.000Z",
      title: "A new customer signed up",
      body: "Review the account and block it if it looks wrong.",
      link: { resource: "customers", id: 1 },
    },
  ],
})

const notifications = defineNotifications({
  id: "inbox",
  kinds: {
    [NotificationKind.signup]: { tone: "info", actions: [blockCustomer] },
    [NotificationKind.mention]: { tone: "violet" },
    [NotificationKind.digest]: { toast: false },
  },
  backend,
  resources: [customers],
})

let sent = 0

function SendButton() {
  return (
    <Button
      variant="outline"
      onClick={() => {
        sent += 1
        backend.push({
          id: `sent-${String(sent)}`,
          kind: NotificationKind.mention,
          at: new Date().toISOString(),
          title: `Ana mentioned you (${String(sent)})`,
          link: { resource: "customers", id: 3 },
        })
      }}
    >
      <SendIcon />
      Send a notification
    </Button>
  )
}

export default function NavNotificationsDemo() {
  return (
    <Backoffice>
      {() => (
        <div className="flex items-center gap-items">
          <SendButton />
          <NavNotifications notifications={notifications} />
        </div>
      )}
    </Backoffice>
  )
}
