"use client"

import {
  invalidRowsText,
  refusalReason,
  ResourceAction,
  storedValues,
  unavailableError,
  type DataLabels,
  type Import,
  type ImportCheckOptions,
  type Session,
  type StandardIssue,
} from "@eskais/app-sdk"
import { invalidateResource, relationContext, useAgentSession, useResourceLayer } from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"

import { issueFromSchema, resolveFormMessage } from "@/components/ui/form-messages"
import { resourceImport, type ResourceImportHandle } from "@/components/ui/resource-import-primitive"
import { isRecord } from "@/lib/narrow"

const { Root: ImportRoot } = createParts(resourceImport, { root: "span" })

/** How a row's problems read, and where its related records are looked up. */
function importChecking(
  client: QueryClient,
  labels: Pick<DataLabels, "issues" | "missingRecord">,
  session: Session | undefined,
): ImportCheckOptions {
  return {
    describe: (issue: StandardIssue, values: unknown) =>
      resolveFormMessage(issueFromSchema(issue, values), labels.issues),
    missing: labels.missingRecord,
    context: { ...relationContext(client, session), signal: new AbortController().signal, session },
  }
}

/**
 * The import for agents: "Customers import", whose `import({ rows })` checks every row first and is refused with how
 * many are invalid and the first three. An amount in minor units is given as it reads: 12.34, not 1234.
 */
function ResourceImportAgent<T, Id, F>({ importer }: { importer: Import<T, Id, F> }) {
  const { labels, audit, resource } = useResourceLayer(importer.resource)
  const session = useAgentSession()
  const client = useQueryClient()
  const handle: ResourceImportHandle = {
    refusal: labels.refusal,
    gate: () =>
      refusalReason(resource.check(ResourceAction.import, undefined, { session, notAllowed: labels.notAllowed })),
    async import(args) {
      const rows: unknown = isRecord(args) ? args.rows : args
      if (!Array.isArray(rows)) throw unavailableError("import", "it needs { rows }", labels.refusal)
      const context = { signal: new AbortController().signal, session }
      const fields = importer.fields()
      const stored = rows.map((row: unknown) => (isRecord(row) ? storedValues(fields, row) : row))
      const read = await importer.check(stored, 1, importChecking(client, labels, session))
      const checked = await importer.dryRun(read, context)
      if (checked.invalid.length > 0) throw new Error(`import isn't valid: ${invalidRowsText(checked.invalid)}.`)
      const result = await importer.run(checked.valid, { ...context, audit })
      void invalidateResource(client, resource)
      return result
    },
  }
  return <ImportRoot handle={handle} aria-label={labels.importTool(resource.label(2))} className="sr-only" />
}

export { importChecking, ResourceImportAgent }
