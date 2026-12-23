import { packageKeys } from "./app-locale.ts"

/**
 * The shipped catalog's words for common actions and answers, by meaning: `msg(std.save)`, `t(std.cancel)`. Every
 * shipped locale has them, so an app reuses these keys instead of adding its own "Save" or "Cancel".
 */
export const std = packageKeys({
  save: "save",
  cancel: "cancel",
  edit: "edit",
  remove: "remove",
  delete: "remove",
  restore: "restore",
  undo: "undo",
  open: "open",
  close: "close",
  back: "back",
  next: "next",
  retry: "retry",
  confirm: "confirm",
  ok: "ok",
  stop: "stop",
  discard: "discard",
  yes: "yes",
  no: "no",
  loading: "loading",
  notSet: "notSet",
  actions: "actions",
  columns: "columns",
  export: "exportFile",
  import: "importFile",
  loadMore: "loadMore",
  clearSelection: "clearSelection",
  signIn: "session.signIn",
  signOut: "session.signOut",
})
export type StdKey = (typeof std)[keyof typeof std]

/**
 * The shipped catalog's words for fields most resources have, under `fields.<field>`. A resource's column, field and
 * filter take `resources.<key>.fields.<field>`, then its schema's title, then this, so a resource sets only the
 * fields whose word differs.
 */
export const stdField = packageKeys({
  name: "fields.name",
  title: "fields.title",
  description: "fields.description",
  email: "fields.email",
  phone: "fields.phone",
  address: "fields.address",
  city: "fields.city",
  country: "fields.country",
  status: "fields.status",
  type: "fields.type",
  category: "fields.category",
  tags: "fields.tags",
  notes: "fields.notes",
  owner: "fields.owner",
  code: "fields.code",
  date: "fields.date",
  amount: "fields.amount",
  price: "fields.price",
  quantity: "fields.quantity",
  total: "fields.total",
  currency: "fields.currency",
  createdAt: "fields.createdAt",
  createdBy: "fields.createdBy",
  updatedAt: "fields.updatedAt",
  updatedBy: "fields.updatedBy",
})
export type StdFieldKey = (typeof stdField)[keyof typeof stdField]

/** A state whose word differs from the action's in some language: "Open" is `std.open` (Abrir) or this (Abierto). */
export const stdState = packageKeys({
  open: "states.open",
  closed: "states.closed",
})
export type StdStateKey = (typeof stdState)[keyof typeof stdState]
