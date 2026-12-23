import { icuEnglish } from "./icu-english.ts"

export const threadEn = {
  title: "Conversation",
  of: "Conversation on {title}",
  empty: "No messages yet.",
  loadMore: "Show earlier messages",
  reply: "Reply",
  note: "Note",
  kind: "Message type",
  message: "Message",
  replyPlaceholder: "Write a reply…",
  notePlaceholder: "Write a note only your team sees…",
  sendReply: "Send reply",
  addNote: "Add note",
  internal: "Internal note",
  someone: "Someone",
  notAllowedRead: "You can't see this conversation",
  notAllowed: "You can't post this here",
  emptyMessage: "the message is empty",
  noMore: "there are no earlier messages",
}

export const seriesEn = /* @__PURE__ */ icuEnglish({
  frequency: "Repeats",
  never: "Doesn't repeat",
  daily: "Every day",
  weekly: "Every week",
  ends: "Ends",
  until: "On a date",
  count: "After a number of dates",
  untilDate: "Last date",
  times: "Number of dates",
  summary: "{count, plural, one {# date} other {# dates}}, the last on {last}",
  conflicts: "{count, plural, one {This date is already taken:} other {These # dates are already taken:}}",
  skip: "Save available dates only",
  created: "{count, number} saved; {skipped, plural, one {# date} other {# dates}} skipped",
  scope: {
    single: "This one only",
    following: "This and the following ones",
    all: "The whole series",
  },
})

export const boardEn = {
  name: "{Other} board",
  cards: "{Other} cards",
  wip: "{count}/{limit}",
  moveTo: "Move {title} to…",
  loadedTotal: "{field} (loaded cards)",
}

export const dashboardEn = {
  figures: "{name} figures",
  metrics: "{name} metrics",
  target: "Target {target}",
  limit: "Limit {limit} ({usage})",
  comparison: "vs the period before",
}
