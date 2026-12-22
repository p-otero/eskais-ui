import {
  ActionRefusedError,
  DecisionKind,
  RefusalKind,
  ResourceAction,
  SortDirection,
  type DataLabels,
  type Locale,
  type Resource,
} from "@eskais/app-sdk"
import { isNamedAs, RefusalSubject, refuseUnknown, storedFilter } from "@eskais/app-sdk/blocks"
import { ExportFormat } from "@eskais/app-sdk/files"
import type { useAgentSession, useDataLayer } from "@eskais/app-sdk/react"
import type { QueryClient } from "@tanstack/react-query"

import { isOneOf, isRecord, stringOf } from "@/lib/narrow"

type Wording = ConstructorParameters<typeof ActionRefusedError>[2]

function refusal(action: string, reason: string, wording?: Wording, code?: RefusalKind) {
  return new ActionRefusedError(
    action,
    { kind: DecisionKind.denied, code: code ?? RefusalKind.unavailable, reason },
    wording,
  )
}

type Context = {
  client: QueryClient
  router: ReturnType<typeof useDataLayer>["router"]
  /** The agent's, acting for the person: its grant limits it and the audit log names it. */
  session: ReturnType<typeof useAgentSession>
  errors: ReturnType<typeof useDataLayer>["errors"]
  labels: DataLabels
  locale: Locale
  localeCode: string
}

type Values = Readonly<Record<string, unknown>>

// Security: a name the person never sees is refused as one that doesn't exist, so its rows can't be told apart by it.
function assertNamed<T, Id, F>(
  resource: Resource<T, Id, F>,
  action: string,
  subject: RefusalSubject,
  names: readonly string[],
  { session, locale, labels }: Pick<Context, "session" | "locale" | "labels">,
) {
  const unseen = names.find((name) => !isNamedAs(subject, resource, name, session))
  if (unseen !== undefined) throw refusal(action, refuseUnknown(subject, unseen, locale).reason, labels.refusal)
}

function askedList<T, Id, F>(resource: Resource<T, Id, F>, action: string, args: Values, context: Context) {
  const sort = Array.isArray(args.sort) ? args.sort.filter(isSort) : undefined
  assertNamed(resource, action, RefusalSubject.filter, Object.keys(isRecord(args.filter) ? args.filter : {}), context)
  assertNamed(resource, action, RefusalSubject.sortableColumn, sort?.map(({ field }) => field) ?? [], context)
  return {
    filter: givenFilter(resource, args.filter),
    search: typeof args.search === "string" ? args.search : undefined,
    sort: sort ?? resource.defaultSort,
  }
}

const givenFilter = <T, Id, F>(resource: Resource<T, Id, F>, filter: unknown) =>
  resource.filterOf(isRecord(filter) ? storedFilter(resource, filter) : filter)

const exportFormats = Object.values(ExportFormat)

const isExportFormat = (value: unknown): value is ExportFormat => isOneOf(exportFormats, value)

function exportOptions(args: unknown, context: Context) {
  const options = isRecord(args) ? args : {}
  if (options.format !== undefined && !isExportFormat(options.format)) {
    const unknown = refuseUnknown(RefusalSubject.format, stringOf(options.format), context.locale)
    throw refusal(ResourceAction.export, unknown.reason, context.labels.refusal)
  }
  return options
}

function isSort(value: unknown): value is { field: string; direction: SortDirection } {
  return isRecord(value) && typeof value.field === "string" && isOneOf(Object.values(SortDirection), value.direction)
}

export { askedList, assertNamed, exportOptions, givenFilter, isExportFormat, refusal }
export type { Context as AgentContext }
