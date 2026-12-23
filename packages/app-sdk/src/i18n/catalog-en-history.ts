import { icuEnglish } from "./icu-english.ts"

/** The part of `historyEn` that words a value the person may not see. */
export const hiddenEn = { hiddenValue: "Hidden" }

export const historyEn = /* @__PURE__ */ icuEnglish({
  title: "History",
  view: "View history",
  of: "History of {title}",
  empty: "No changes recorded yet.",
  loadMore: "Load more",
  notAllowed: "You can't see this record's history",
  created: "Created",
  updated: "Updated",
  removed: "Deleted",
  someone: "Someone",
  entry:
    "{kind, select, created {{actor} created the record} removed {{actor} deleted the record} other {{actor} changed {fields}}}",
  did: "{actor} {did}",
  atStep: "{entry} ({step})",
  withReason: "{entry}: {reason}",
  change: "{field}: {before} → {after}",
  hidden: "{field}: changed (hidden)",
  field: "Field",
  before: "Before",
  after: "After",
  ...hiddenEn,
  row: "{field} #{id}",
  inRow: "{field} ({row})",
  rowAdded: "Added {row}",
  rowRemoved: "Removed {row}",
  changes: "{count, plural, one {# change} other {# changes}}",
  noChanges: "No field changed.",
  reason: "Reason: {reason}",
  noEntry: "there's no entry {entry}",
  noMore: "there are no older entries",
})
