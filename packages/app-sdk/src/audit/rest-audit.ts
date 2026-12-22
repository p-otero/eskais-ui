import type { Page } from "../core/contracts.ts"
import { isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { auditLists } from "../services/page-shapes.ts"
import { feedPageOf, restBase, restFeed, withQuery, type RestClientOptions } from "../services/rest-json.ts"
import { AuditOutcome, type AuditEntry, type AuditQuery, type AuditSink } from "./audit.ts"

export type RestAuditSinkOptions = RestClientOptions & {
  /** Default 1. */
  pageBase?: 0 | 1
}

const outcomes = valuesOf(AuditOutcome)

function isEntry(value: unknown): value is AuditEntry {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.at) &&
    isString(value.operation) &&
    isOneOf(outcomes, value.outcome) &&
    Array.isArray(value.actors)
  )
}

/**
 * An audit sink over HTTP: the browser's entries go to your backend, which keeps them. `POST <base>` appends one and
 * `GET <base>?outcome=&actor=&actorId=&resource=&q=&page=&size=` lists them, newest first.
 */
export function restAuditSink(base: string, options: RestAuditSinkOptions = {}): AuditSink {
  const feed = restFeed(options)
  const root = restBase(base)
  return {
    async append(entry, context) {
      await feed.post(root, entry, context)
    },
    async list(query: AuditQuery, context): Promise<Page<AuditEntry>> {
      const params = new URLSearchParams()
      const filters: [string, string | undefined][] = [
        ["outcome", query.outcome],
        ["actor", query.actor],
        ["actorId", query.actorId],
        ["resource", query.resource],
        ["q", query.search],
      ]
      for (const [name, value] of filters) if (value !== undefined && value !== "") params.set(name, value)
      const page = feedPageOf(
        await feed.get(
          withQuery(root, params),
          { size: query.size ?? 50, position: { page: query.page ?? 1 } },
          context,
        ),
        auditLists,
      )
      return { ...page, items: page.items.filter(isEntry) }
    },
  }
}
