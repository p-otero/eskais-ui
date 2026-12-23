"use client"

import { ActionRefusedError, importLabelsOf } from "@eskais/app-sdk"
import { invalidRowsText, storedValues } from "@eskais/app-sdk/blocks"
import {
  DecisionKind,
  RefusalKind,
  ResourceAction,
  type DataLabels,
  type Decision,
  type Session,
  type StandardIssue,
} from "@eskais/app-sdk"
import { type Import, type ImportCheckOptions, type ImportSummary } from "@eskais/app-sdk/files"
import { invalidateResource } from "@eskais/app-sdk/react"
import { relationContext } from "@eskais/app-sdk/blocks/react"
import { useAgentSession } from "@eskais/app-sdk/react"
import { useLabels, useResourceLayer } from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useState } from "react"

import { issueFromSchema, resolveFormMessage } from "@/components/ui/form-messages"
import { summaryTexts } from "@/components/ui/resource-import-preview"
import { resourceImport, type ResourceImportHandle } from "@/components/ui/resource-import-primitive"
import { isRecord } from "@/lib/narrow"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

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
 * many are invalid and the first three. An amount in minor units is given as it reads: 12.34, not 1234. Its answer
 * says in `leftOut` which values a rule kept out, by field and row, and so does its `value` in a snapshot.
 */
function ResourceImportAgent<T, Id, F>({ importer }: { importer: Import<T, Id, F> }) {
  const { labels, audit, localeCode, resource } = useResourceLayer(importer.resource)
  const importLabels = useLabels(importLabelsOf, resource)
  const session = useAgentSession()
  const client = useQueryClient()
  const [summary, setSummary] = useState<ImportSummary | undefined>()
  const said =
    summary &&
    summaryTexts(summary, {
      labels: importLabels,
      fieldLabel: (path) => resource.fieldLabel(path),
      locale: localeCode,
    })
  const outcome = said && [said.counts, ...said.leftOut].join(" ")
  const handle: ResourceImportHandle = {
    refusal: labels.refusal,
    gate: () =>
      decisionReason(resource.check(ResourceAction.import, undefined, { session, notAllowed: labels.notAllowed })),
    async import(args) {
      const rows: unknown = isRecord(args) ? args.rows : args
      if (!Array.isArray(rows))
        throw new ActionRefusedError(
          "import",
          { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: "it needs { rows }" },
          labels.refusal,
        )
      const context = { signal: new AbortController().signal, session }
      const fields = importer.fields()
      const stored = rows.map((row: unknown) => (isRecord(row) ? storedValues(fields, row) : row))
      const read = await importer.check(stored, 1, importChecking(client, labels, session))
      const checked = await importer.dryRun(read, context)
      if (checked.invalid.length > 0) throw new Error(`import isn't valid: ${invalidRowsText(checked.invalid)}.`)
      const result = await importer.run(checked.valid, { ...context, audit })
      setSummary(result)
      void invalidateResource(client, resource)
      return result
    },
  }
  return (
    <ImportRoot
      handle={handle}
      {...(outcome === undefined ? {} : { outcome })}
      aria-label={importLabels.importTool(resource.label(2))}
      className="sr-only"
    >
      <output>{outcome}</output>
    </ImportRoot>
  )
}

export { importChecking, ResourceImportAgent }
