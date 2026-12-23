import { icuEnglish } from "./icu-english.ts"

const readOnly = "this resource is read-only"
const noSoftDelete = "this resource has no soft delete"
const noHistory = "this resource keeps no history"
const alreadyRunning = "it's already running"
const confirmHost = "it asks before it runs, and this page can't ask"

/** The part of `refusalsEn` that a resource words on its own. */
export const resourceRefusalsEn = { readOnly, noSoftDelete, noHistory }

/** The part of `tenantEn` that a service words on its own: a request sent with no active tenant. */
export const requestTenantEn = { none: "No workspace is active." }

/** The part of `refusalsEn` that an action words on its own. */
export const actionRefusalsEn = { alreadyRunning, confirmHost }

export const refusalsEn = /* @__PURE__ */ icuEnglish({
  readOnly,
  noSoftDelete,
  noHistory,
  importFormats: "this import takes {formats} files",
  exportFormats: "this export takes {formats} files",
  exportTooLarge: "{count} rows exceed this export's limit of {limit}",
  columnFull: "{column} is at its limit of {limit}",
  unknown:
    'no {kind, select, page {page} navGroup {group} shortcut {shortcut} metric {metric} filter {filter} scope {scope} view {view} column {column} sortableColumn {sortable column} editableColumn {editable column} format {format} relation {relation} record {record here} file {file} notification {notification on show} jobRun {run} other {entry}} named "{name}"',
  noSelection: "there is no selection here",
  nothingSelected: "nothing is selected",
  recordLacks: "the record has no {name}",
  noExport: "this list offers no export",
  emptyText: "the text is empty",
  stillLoading: "it's still loading; ask again in a moment",
  alreadyRunning,
  confirmHost,
  firstPage: "pages start at 1",
  pageCount: "there {count, plural, one {is # page} other {are # pages}}",
  presetView: '"{name}" is one of the app\'s own views',
  groupFixed: 'the group "{name}" doesn\'t fold',
  sessionEnded: "the session has already ended",
  uploadSettled: "{name} isn't waiting or uploading",
  uploadNotFailed: "{name} hasn't failed or been cancelled",
  jobFixed: "it can't be cancelled",
  jobEnded: "it has already ended",
  jobElsewhere: "it belongs to another organisation",
  fieldReadOnly: "the field is read-only",
  fieldHidden: "the field isn't asked for with these values",
  recordChanged: "the record changed since it was read",
  noRecordPage: "these records have no page of their own",
  nothingToRetry: "there's nothing to retry",
  choices: "{reason}; there are: {choices}",
})

export const handlerEn = {
  noPath: "No such path.",
  noRecord: "No such record.",
  signedOut: "Not signed in.",
  notAllowed: "Not allowed.",
  notJson: "The request body isn't JSON.",
  idChanged: "The id can't change.",
  keyChanged: '"{key}" can\'t change.',
  notAFilter: '"{key}" isn\'t a filter of this resource.',
  changed: "The record changed since it was read.",
  updateNeedsId: "Updates need an id.",
  createOnCollection: "Create posts to the collection.",
  removeById: "This route removes by id only.",
  failed: "Something went wrong.",
}
