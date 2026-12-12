import type { Page } from "../core/contracts.ts"
import { isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { feedPageOf, restFeed, type RestFeedOptions } from "../services/rest-json.ts"
import { AuditOutcome, type AuditEntry, type AuditQuery, type AuditSink } from "./audit.ts"

export type RestAuditSinkOptions = Pick<RestFeedOptions, "backend" | "fetch" | "headers" | "pageBase"> & {
  /** `POST url` appends an entry; `GET url?outcome=&actor=&resource=&q=&page=&size=` lists, newest first. */
  url: string
}

const outcomes = valuesOf(AuditOutcome)

function isEntry(value: unknown): value is AuditEntry {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isNumber(value.at) &&
    isString(value.operation) &&
    isOneOf(outcomes, value.outcome) &&
    Array.isArray(value.actors)
  )
}

/** An audit sink over HTTP: the browser's entries go to your backend, which keeps them. */
export function restAuditSink(options: RestAuditSinkOptions): AuditSink {
  const feed = restFeed(options)
  return {
    async append(entry, context) {
      await feed.post(options.url, entry, context)
    },
    async list(query: AuditQuery, context): Promise<Page<AuditEntry>> {
      const params = new URLSearchParams()
      const filters: [string, string | undefined][] = [
        ["outcome", query.outcome],
        ["actor", query.actor],
        ["actorId", query.actorId],
        ["resource", query.resource],
        ["tenant", query.tenant],
        ["q", query.search],
      ]
      for (const [name, value] of filters) if (value !== undefined && value !== "") params.set(name, value)
      const text = params.toString()
      const url = text === "" ? options.url : `${options.url}?${text}`
      const page = feedPageOf(
        await feed.get(url, { size: query.size ?? 50, position: { page: query.page ?? 1 } }, context),
        ["entries"],
      )
      return { ...page, items: page.items.filter(isEntry) }
    },
  }
}
