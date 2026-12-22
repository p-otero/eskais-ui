import type { Locale } from "../i18n/locale.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { Session } from "../session/session.ts"
import type { Asked, AskedContext, AskedField } from "./asked-values.ts"
import type { Stage } from "./field-constants.ts"
import type { HiddenRules } from "./field-json.ts"
import type { Fields } from "./field.ts"

type Hides = Readonly<
  Record<string, ((values: unknown, context: { row: unknown; session: Session | undefined }) => boolean) | undefined>
>

/** What a body's fields need to be checked and sent. */
export type BodyTools = {
  schema(fields: Fields, stage: Stage, hidden?: HiddenRules): StandardSchema<unknown, Record<string, unknown>>
  fields(fields: Fields, hides: Hides | undefined): readonly AskedField[]
  asked(fields: readonly AskedField[], given: unknown, context?: AskedContext): Asked
  /** What a required field without a value says. */
  required(locale: Locale | undefined): string
}

let tools: BodyTools | undefined

/** Installed by every field function. Perf: an action or settings without fields ships without what checks them. */
export function installBodyTools(given: BodyTools): void {
  tools ??= given
}

/** What checks the bodies of fields some field function made. */
export function bodyTools(): BodyTools {
  if (tools === undefined) throw new TypeError("These fields come from no field function: write `{ amount: money() }`.")
  return tools
}

/** `inputSchema` of fields some field function made. */
export const bodyOf: BodyTools["schema"] = (fields, stage, hidden) => bodyTools().schema(fields, stage, hidden)
