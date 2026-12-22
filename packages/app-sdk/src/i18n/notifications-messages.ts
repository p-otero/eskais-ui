import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { notificationsScreenEn } from "./catalog-en-notifications.ts"
import type { NotificationsScreenLabels } from "../core/notifications-labels.ts"
import type { MessageValues } from "./format.ts"

/** `NotificationsScreenLabels` in a locale; `useLabels(notificationsScreenLabelsOf)` reads it in the layer's. */
export const notificationsScreenLabelsOf: LabelsOf<NotificationsScreenLabels> = /* @__PURE__ */ defineLabels(
  { notificationsScreen: notificationsScreenEn },
  ({ t }) => {
    const n = (key: string, values?: MessageValues) => t(`notificationsScreen.${key}`, values)
    return {
      title: n("title"),
      bell: (count) => n("bell", { count }),
      overflow: (count) => n("overflow", { count }),
      inbox: n("inbox"),
      archived: n("archived"),
      empty: n("empty"),
      archivedEmpty: n("archivedEmpty"),
      unread: n("unread"),
      open: n("open"),
      markSeen: n("markSeen"),
      markRead: n("markRead"),
      markUnread: n("markUnread"),
      markAllRead: n("markAllRead"),
      archive: n("archive"),
      unarchive: n("unarchive"),
      snooze: n("snooze"),
      remove: n("remove"),
      removeAll: n("removeAll"),
      removeTitle: (count) => n("removeTitle", { count }),
      removeAllTitle: (box) => n("removeAllTitle", { box }),
      removeWarning: n("removeWarning"),
      unsupported: n("unsupported"),
      laterToday: n("laterToday"),
      tomorrow: n("tomorrow"),
      nextWeek: n("nextWeek"),
      more: (title) => n("more", { title }),
      mute: (kind) => n("mute", { kind }),
      viewAll: n("viewAll"),
      loadMore: n("loadMore"),
      reconnecting: n("reconnecting"),
      noLink: n("noLink"),
      cantMute: n("cantMute"),
      all: n("all"),
      kinds: n("kinds"),
      selected: (count) => n("selected", { count }),
      preferences: {
        toasts: n("preferences.toasts"),
        muted: n("preferences.muted"),
        notKinds: n("preferences.notKinds"),
        notBoolean: n("preferences.notBoolean"),
      },
    }
  },
)
