import {
  ActionTargetKind,
  actionFields,
  amountsSchema,
  issueText,
  storedValues,
  validate,
  type ActionTarget,
  type AnyAction,
  type Session,
} from "@eskais/app-sdk"

import { isRecord } from "@/lib/narrow"

/** What an agent gives an action, its amounts in minor units stored: 12.34 as 1234. Throws why for one that can't be. */
async function storedInput(
  action: AnyAction,
  target: ActionTarget<unknown>,
  input: unknown,
  session: Session | undefined,
) {
  if (!isRecord(input)) return input
  const row = target.kind === ActionTargetKind.row ? target.row : undefined
  const fields = actionFields(action, { row, session })
  const stored = storedValues(fields, input)
  const { issues } = await validate(amountsSchema(undefined, fields, { locale: action.locale }), stored)
  if (issues !== undefined) throw new Error(`${action.id} isn't valid: ${issueText(issues)}`)
  return stored
}

export { storedInput }
