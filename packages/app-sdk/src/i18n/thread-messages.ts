import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { threadEn } from "./catalog-en-records.ts"
import type { ThreadLabels } from "../core/thread-labels.ts"
import type { MessageValues } from "./format.ts"

/** `ThreadLabels` in a locale; `useLabels(threadLabelsOf)` reads it in the layer's. */
export const threadLabelsOf: LabelsOf<ThreadLabels> = /* @__PURE__ */ defineLabels({ thread: threadEn }, ({ t }) => {
  const m = (key: string, values?: MessageValues) => t(`thread.${key}`, values)
  return {
    title: m("title"),
    of: (title) => m("of", { title }),
    empty: m("empty"),
    loadMore: m("loadMore"),
    reply: m("reply"),
    note: m("note"),
    kind: m("kind"),
    message: m("message"),
    replyPlaceholder: m("replyPlaceholder"),
    notePlaceholder: m("notePlaceholder"),
    sendReply: m("sendReply"),
    addNote: m("addNote"),
    internal: m("internal"),
    someone: m("someone"),
    notAllowedRead: m("notAllowedRead"),
    notAllowed: m("notAllowed"),
    emptyMessage: m("emptyMessage"),
    noMore: m("noMore"),
  }
})
