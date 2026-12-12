import { ExportFormat, ServiceErrorKind } from "../../core/constants.ts"
import type { CallContext, Page, Query } from "../../core/contracts.ts"
import { ServiceFailure, serviceError } from "../../core/errors.ts"
import { isOneOf, valuesOf } from "../../core/guards.ts"
import { AppActionRefusedError } from "../../core/refusal.ts"
import type { AnyExport } from "../../export/define-export.ts"
import { exportParams } from "../../export/export-body.ts"
import { packageText } from "../../i18n/app-locale.ts"
import type { Session } from "../../session/session.ts"

export type ExportRequest = {
  exporter: AnyExport
  request: Request
  params: URLSearchParams
  session: Session | undefined
  query: Omit<Query<unknown>, "position" | "size">
  /** A page of the list with the rows the session may read. */
  list: (query: Query<unknown>, context: CallContext) => Promise<Page<unknown>>
}

const exportFormats = valuesOf(ExportFormat)

function invalid(message: string): never {
  throw new ServiceFailure(serviceError(ServiceErrorKind.validation, message))
}

const attachment = (filename: string) =>
  `attachment; filename="${filename.replace(/[^\w.-]/gu, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`

/** The list's file, streamed a page at a time; an unknown format or a count over the limit is a validation error. */
export async function exportResponse({ exporter, request, params, session, query, list }: ExportRequest) {
  const format = params.get(exportParams.format)
  if (!isOneOf(exportFormats, format))
    invalid(packageText("refusals.exportFormats", { formats: exporter.formats.join(", ") }))
  const columns = params
    .get(exportParams.columns)
    ?.split(",")
    .filter((key) => key !== "")
  try {
    const made = await exporter.stream(query, {
      format,
      session,
      signal: request.signal,
      ...(columns === undefined ? {} : { columns }),
      list,
    })
    return new Response(made.body, {
      headers: {
        "content-type": made.mediaType,
        "content-disposition": attachment(made.filename),
        "cache-control": "no-store",
      },
    })
  } catch (error) {
    if (error instanceof AppActionRefusedError) invalid(error.reason ?? error.message)
    throw error
  }
}
