import type { CallContext } from "../core/contracts.ts"
import { isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { refuse } from "../core/refusal.ts"
import { packageText } from "../i18n/app-locale.ts"
import { restFeed, type RestFeedOptions } from "../services/rest-json.ts"
import { ActorKind, actorsOf } from "../session/actor.ts"
import type { Approval, ApprovalQuery, ApprovalSource } from "./approval.ts"
import { ApprovalStatus } from "./approval-refusal.ts"

export type RestApprovalsOptions = Pick<RestFeedOptions, "backend" | "fetch" | "headers"> & {
  /** `approvalsHandler`'s route: `GET url?status=` lists, `POST url/<id>` with `{ decision, note }` decides. */
  url: string
  /** Names its queries: `approvals` by default. */
  id?: string
}

const statuses = valuesOf(ApprovalStatus)

/** Whether a JSON value reads as an approval: its id, status, action, label and times. */
export function isApproval(value: unknown): value is Approval {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.action) &&
    isString(value.label) &&
    isOneOf(statuses, value.status) &&
    isNumber(value.requestedAt) &&
    isNumber(value.expiresAt) &&
    Array.isArray(value.requestedBy) &&
    Array.isArray(value.ids)
  )
}

function listOf(raw: unknown): readonly Approval[] {
  const items = isRecord(raw) && Array.isArray(raw.items) ? raw.items : Array.isArray(raw) ? raw : []
  return items.filter(isApproval)
}

function queryOf(query: ApprovalQuery) {
  const params = new URLSearchParams()
  const status = query.status
  for (const one of status === undefined ? [] : isString(status) ? [status] : status) params.append("status", one)
  if (query.tenant !== undefined) params.set("tenant", query.tenant)
  const text = params.toString()
  return text === "" ? "" : `?${text}`
}

/**
 * The approval inbox over HTTP, against `approvalsHandler`: the server keeps the store and runs what a person
 * approves. Agents never decide; the server checks every other rule.
 */
export function restApprovals(options: RestApprovalsOptions): ApprovalSource {
  const feed = restFeed(options)
  const base = options.url.replace(/\/$/, "")
  const send = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init))
  async function list(query: ApprovalQuery, context: CallContext) {
    if (options.backend)
      return listOf(await options.backend.get(`${base}${queryOf(query)}`, { signal: context.signal }))
    const response = await send(`${base}${queryOf(query)}`, {
      headers: { accept: "application/json" },
      signal: context.signal,
    })
    return listOf(await response.json())
  }
  return {
    id: options.id ?? "approvals",
    list,
    async decide(id, decision, given) {
      const context: CallContext = { signal: given.signal ?? new AbortController().signal, session: given.session }
      const body = { decision, ...(given.note === undefined ? {} : { note: given.note }) }
      const answer = await feed.post(`${base}/${encodeURIComponent(id)}`, body, context)
      if (!isApproval(answer)) throw new TypeError(`${base}/${id} didn't answer with an approval.`)
      return answer
    },
    checkDecision(_approval, context = {}) {
      const [first] = actorsOf(context.session)
      return first?.kind === ActorKind.person ? true : refuse(packageText("governance.needsPerson"))
    },
  }
}
