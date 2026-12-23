/** What a field holds. One function makes each: `textField`, `moneyField`, `choiceField`… */
export const FieldType = {
  text: "text",
  number: "number",
  money: "money",
  date: "date",
  datetime: "datetime",
  time: "time",
  duration: "duration",
  color: "color",
  tags: "tags",
  recurrence: "recurrence",
  choice: "choice",
  flag: "flag",
  file: "file",
  image: "image",
  relation: "relation",
  lines: "lines",
  group: "group",
  data: "data",
} as const
export type FieldType = (typeof FieldType)[keyof typeof FieldType]

/** Where a field is written, when it isn't both: in a create only (an SKU), or in an edit only. */
export const Stage = { create: "create", update: "update" } as const
export type Stage = (typeof Stage)[keyof typeof Stage]

/** How a field filters the list, when it isn't by one value. Numbers, money and dates always go from one to another. */
export const Filter = { multiple: "multiple" } as const
export type Filter = (typeof Filter)[keyof typeof Filter]

/** How a range of numbers compares; `between` takes both ends. */
export const NumberOp = {
  eq: "eq",
  neq: "neq",
  lt: "lt",
  lte: "lte",
  gt: "gt",
  gte: "gte",
  between: "between",
} as const
export type NumberOp = (typeof NumberOp)[keyof typeof NumberOp]

/** A column the person turns on from the table's columns menu. */
export const Column = { optional: "optional" } as const
export type Column = (typeof Column)[keyof typeof Column]

/** A value the list leaves out and the record's own read has: an order's lines. */
export const Loaded = { detail: "detail" } as const
export type Loaded = (typeof Loaded)[keyof typeof Loaded]

/** Money as the backend keeps it: whole minor units (1234 is 12.34 €), or the amount (12.34). */
export const MoneyUnits = { minor: "minor", major: "major" } as const
export type MoneyUnits = (typeof MoneyUnits)[keyof typeof MoneyUnits]

/** What a text is: it picks its control, its check and how it reads. */
export const TextFormat = {
  plain: "plain",
  multiline: "multiline",
  markdown: "markdown",
  email: "email",
  phone: "phone",
  url: "url",
  password: "password",
} as const
export type TextFormat = (typeof TextFormat)[keyof typeof TextFormat]

/** How a choice reads: a pill with its tone (the default when its values have tones), a badge, or plain text. */
export const ChoiceLook = { status: "status", badge: "badge", text: "text" } as const
export type ChoiceLook = (typeof ChoiceLook)[keyof typeof ChoiceLook]

/** What a form picks a choice with: radios for up to three and a select for more, by default. */
export const ChoiceControl = { select: "select", radio: "radio" } as const
export type ChoiceControl = (typeof ChoiceControl)[keyof typeof ChoiceControl]

/** What a form turns a flag with: a switch by default. A `checkbox` filters with one too: checked, only the `true` ones. */
export const FlagControl = { switch: "switch", checkbox: "checkbox" } as const
export type FlagControl = (typeof FlagControl)[keyof typeof FlagControl]

/** How an image reads: a thumbnail by default, or a person's or company's avatar. */
export const ImageLook = { thumbnail: "thumbnail", avatar: "avatar" } as const
export type ImageLook = (typeof ImageLook)[keyof typeof ImageLook]
