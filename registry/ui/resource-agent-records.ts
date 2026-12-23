import { FormStage, type Resource } from "@eskais/app-sdk"
import {
  amountRelations,
  askedValues,
  formSchemaOf,
  issueText,
  resolveRelations,
  seenRecord,
  validate,
} from "@eskais/app-sdk/blocks"
import { relationContext } from "@eskais/app-sdk/blocks/react"

import type { AgentContext as Context } from "@/components/ui/resource-agent-asked"

const signal = () => new AbortController().signal

/** Validates values with the resource's form schema, failing the step with every field's message. */
async function checked<T, Id, F>(
  resource: Resource<T, Id, F>,
  stage: FormStage,
  values: unknown,
  { session, labels, record, saved }: Pick<Context, "session" | "labels"> & { record?: unknown; saved?: unknown },
) {
  const fields = resource.formFields(stage)
  const keys = fields.map((field) => field.key)
  const row = stage === FormStage.edit ? record : undefined
  const { refused } = askedValues(fields, values, { row, session, record, saved })
  if (refused.length > 0) {
    const why = refused.map((path) => `${path}: ${labels.refusals.fieldHidden}`).join("; ")
    throw new Error(`${stage === FormStage.create ? "create" : "update"} isn't valid: ${why}.`)
  }
  const schema = formSchemaOf(resource, stage, keys, { record, session })
  if (!schema) return values
  const result = await validate(schema, values)
  if (result.issues !== undefined)
    throw new Error(`${stage === FormStage.create ? "create" : "update"} isn't valid: ${issueText(result.issues)}.`)
  return result.value
}

const currencyContext = ({ client, session }: Context) => ({
  ...relationContext(client, session),
  signal: signal(),
  session,
})

async function seenRows<T, Id, F>(resource: Resource<T, Id, F>, rows: readonly T[], context: Context) {
  const paths = [
    ...resource.recordColumns().flatMap((column) => column.reads ?? []),
    ...amountRelations(resource).flatMap(({ reads }) => reads),
  ]
  const read = paths.length === 0 ? rows : await resolveRelations(resource, rows, paths, currencyContext(context))
  return read.map((row) => seenRecord(resource, row, context.session))
}

export { checked, currencyContext, seenRows, signal }
