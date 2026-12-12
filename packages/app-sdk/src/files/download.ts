import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError, toServiceError } from "../core/errors.ts"
import { errorParserOf, readHttpFailure } from "../errors/formats.ts"

const essence = (mediaType: string | null | undefined) => mediaType?.split(";")[0]?.trim().toLowerCase() ?? ""

const sentInstead = (found: string, wanted: string) =>
  found === "application/problem+json" ||
  (found === "text/html" && wanted !== "text/html") ||
  (found === "application/json" && wanted !== "" && wanted !== "application/json")

/** The answer's file; a page or an error sent in its place rejects with a `ServiceFailure`, never saved as the file. */
export async function fileOf(response: Response, mediaType?: string): Promise<Blob> {
  if (!response.ok) throw new ServiceFailure(errorParserOf(undefined)(await readHttpFailure(response)))
  const found = essence(response.headers.get("content-type"))
  if (sentInstead(found, essence(mediaType)))
    throw new ServiceFailure(serviceError(ServiceErrorKind.server, `The server answered ${found} instead of the file.`))
  return response.blob()
}

const encodedName = /filename\*\s*=\s*UTF-8''([^;]+)/iu
const plainName = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/iu

function nameOf(response: Response): string | undefined {
  const header = response.headers.get("content-disposition") ?? ""
  const encoded = encodedName.exec(header)?.[1]
  if (encoded !== undefined) return decodeURIComponent(encoded.trim())
  const plain = plainName.exec(header)
  return plain?.[1] ?? plain?.[2]?.trim()
}

function follow(href: string, set: (link: HTMLAnchorElement) => void) {
  const link = document.createElement("a")
  link.href = href
  link.rel = "noopener"
  set(link)
  link.click()
}

/** Saves a file made in the page, as a click on a download link does. */
export function saveFile(file: Blob, filename: string): void {
  const url = URL.createObjectURL(file)
  follow(url, (link) => {
    link.download = filename
  })
  // Workaround: Safari and Firefox read the object URL after `click()` returns, so it's revoked later.
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 60_000)
}

export type SaveDownloadOptions = {
  /** Default the server's `Content-Disposition`, else the URL's last segment. */
  filename?: string | undefined
  /** What the file is, so another type in its place fails. */
  mediaType?: string | undefined
  signal?: AbortSignal | undefined
  fetch?: typeof fetch | undefined
}

/**
 * Saves the file at a URL of the app's own site once the server has answered with it: an error rejects with a
 * `ServiceFailure` instead of being saved as the file. Another site's URL (a signed link to storage) opens in a new
 * tab, which downloads an attachment and shows an error as a page.
 */
export async function saveDownload(url: string, options: SaveDownloadOptions = {}): Promise<void> {
  const target = new URL(url, document.baseURI)
  const here = target.origin === location.origin || target.protocol === "blob:" || target.protocol === "data:"
  if (!here) {
    follow(target.href, (link) => {
      link.target = "_blank"
    })
    return
  }
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  let response: Response
  try {
    response = await send(target.href, options.signal === undefined ? {} : { signal: options.signal })
  } catch (error) {
    throw new ServiceFailure(toServiceError(error))
  }
  const file = await fileOf(response, options.mediaType)
  const last = decodeURIComponent(target.pathname.split("/").at(-1) ?? "")
  saveFile(file, options.filename ?? nameOf(response) ?? last)
}
