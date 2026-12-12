import type { CallContext } from "../core/contracts.ts"
import { isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { HttpMethod } from "../services/http-method.ts"
import { feedPageOf, restBase, restClient, withQuery, type RestClientOptions } from "../services/rest-json.ts"
import type { Approval, ApprovalSource } from "./approval.ts"
import { checkPerson } from "./approval-checks.ts"
import { ApprovalStatus } from "./approval-refusal.ts"
import { statusesOf } from "./approval-store.ts"

export type RestApprovalsOptions = RestClientOptions & {
  /** Names its queries: `approvals` by default. */
  id?: string | undefined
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
    isString(value.requestedAt) &&
    isString(value.expiresAt) &&
    Array.isArray(value.requestedBy) &&
    Array.isArray(value.ids)
  )
}

/**
 * The approval inbox over HTTP: `GET <base>?status=` lists and `POST <base>/<id>` with `{ decision, key, note }`
 * decides, as the OpenAPI contract describes. The backend keeps the approvals, checks who asked and who decides, and
 * runs what a person approves.
 */
export function restApprovals(base: string, options: RestApprovalsOptions = {}): ApprovalSource {
  const call = restClient(options)
  const root = restBase(base)
  return {
    id: options.id ?? "approvals",
    async list({ status }, context) {
      const params = new URLSearchParams()
      for (const one of statusesOf(status) ?? []) params.append("status", one)
      const answer = await call(HttpMethod.get, withQuery(root, params), context)
      return feedPageOf(answer, ["approvals"]).items.filter(isApproval)
    },
    async decide(id, decision, { key, note, signal, session }) {
      const context: CallContext = { signal: signal ?? new AbortController().signal, session }
      const body = { decision, ...(key === undefined ? {} : { key }), ...(note === undefined ? {} : { note }) }
      const answer = await call(HttpMethod.post, `${root}/${encodeURIComponent(id)}`, context, body)
      if (!isApproval(answer)) throw new TypeError(`${root}/${id} didn't answer with an approval.`)
      return answer
    },
    checkDecision: (_approval, context = {}) => checkPerson(context.session),
  }
}
