import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

/** What agents can do with the notifications on show. */
const NotificationAgentAction = {
  open: "open",
  markRead: "markRead",
  markAllRead: "markAllRead",
  archive: "archive",
  snooze: "snooze",
  runAction: "runAction",
  mute: "mute",
} as const
type NotificationAgentAction = (typeof NotificationAgentAction)[keyof typeof NotificationAgentAction]

type NavNotificationsHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  /** Every notification on show, by id, with its title and whether it's unread. */
  items(): readonly { value: string; label: string }[]
  /** Why `action` can't run with these arguments now, or nothing. */
  refuse(action: NotificationAgentAction, args: readonly unknown[]): string | undefined
  run(action: NotificationAgentAction, args: readonly unknown[]): Promise<unknown>
}

// Security: the agent bridge passes arguments unchecked; the handle acts only on a notification it shows, by id or title.
const navNotifications = definePrimitive({
  name: "nav-notifications",
  options: { handle: "value" },
  state: (_options: { handle?: NavNotificationsHandle }) => ({}),
  api: (context) => {
    const act = (action: NotificationAgentAction, args: readonly unknown[]) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, "isn't available: the notifications aren't ready")
      const why = handle.refuse(action, args)
      if (why !== undefined) return unavailableBecause(action, why, handle.refusal)
      return handle.run(action, args)
    }
    return {
      items: () => context.options().handle?.items() ?? [],
      open: (notification?: unknown) => act(NotificationAgentAction.open, [notification]),
      markRead: (notification?: unknown) => act(NotificationAgentAction.markRead, [notification]),
      markAllRead: () => act(NotificationAgentAction.markAllRead, []),
      archive: (notification?: unknown) => act(NotificationAgentAction.archive, [notification]),
      snooze: (notification?: unknown, until?: unknown) => act(NotificationAgentAction.snooze, [notification, until]),
      runAction: (notification?: unknown, action?: unknown) =>
        act(NotificationAgentAction.runAction, [notification, action]),
      mute: (kind?: unknown) => act(NotificationAgentAction.mute, [kind]),
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: {
    actions: ["open", "markRead", "markAllRead", "archive", "snooze", "runAction", "mute"],
    items: (api) => api.items(),
  },
})

export { NotificationAgentAction, navNotifications }
export type { NavNotificationsHandle }
