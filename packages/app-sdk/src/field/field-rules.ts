import { JsonType } from "../core/constants.ts"
import type { MoneyDef } from "../money/amount.ts"
import type { Relations } from "../resource/relations.ts"
import type { ResolvedRelation } from "../resource/resource-types.ts"
import type { FieldType, Stage } from "./field-constants.ts"
import type { Issue, Path } from "./field-issues.ts"
import type { FieldSaid } from "./field-said.ts"
import type { AnyField, Fields } from "./field.ts"

export type Json = Record<string, unknown>

export const stringJson: Json = { type: JsonType.string }

/** What a field's type checks in its value, says of it as JSON Schema and relates. Its field function brings it. */
export type TypeRules = {
  /** What's wrong with a value that isn't empty: a record's without a `stage`, a body's with one. */
  readonly issues?: (field: AnyField, value: unknown, path: Path, stage: Stage | undefined) => Issue[]
  /** One value as JSON Schema, before its words, its list and `null`. */
  readonly json?: (field: AnyField, stage: Stage | undefined) => Json
  /** The relation it reads, as `relationIn` answers it. */
  readonly relation?: (key: string, field: AnyField, fields: Fields) => ResolvedRelation
  /** Its entry in the record's relations: what reads, embeds and invalidates related records. */
  readonly related?: (key: string, field: AnyField, fields: Fields) => readonly [string, Relations[string]]
  /** `target` with the currency and the units of money, read when they're asked for; `name` is the field's in a mistake. */
  readonly money?: <Target extends object>(target: Target, said: FieldSaid, name: string) => Target & MoneyDef
}

const installed = new Map<FieldType, TypeRules>()

/** Perf: each field function installs its type's rules, so a resource of text ships no date's or money's. */
export function installRules(type: FieldType, rules: TypeRules): void {
  if (!installed.has(type)) installed.set(type, rules)
}

/** The rules of a type some field function made; `undefined` for one with none of its own (`data`, `file`). */
export const rulesOf = (type: FieldType): TypeRules | undefined => installed.get(type)
