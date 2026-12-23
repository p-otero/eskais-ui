import type { ExportFormat } from "../core/constants.ts"
import { exportMediaType, exportParams } from "../export/export-body.ts"
import { fileOf } from "../files/download.ts"

/** Asks a list's URL for its file with `params`, through `send`, and reads it. */
export async function restExport(
  {
    params,
    format,
    columns,
  }: { params: URLSearchParams; format: ExportFormat; columns?: readonly string[] | undefined },
  send: (accept: string) => Promise<Response>,
): Promise<{ file: Blob }> {
  params.set(exportParams.format, format)
  if (columns) params.set(exportParams.columns, columns.join(","))
  const accept = exportMediaType[format]
  return { file: await fileOf(await send(accept), accept) }
}
