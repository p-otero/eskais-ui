import type { SendRequest } from "./action-request.ts"

let installed: SendRequest | undefined

/** Perf: `defineResource` brings what sends an action's `request`, so an app whose actions have none ships without it. */
export function installRequestSender(send: SendRequest): void {
  installed ??= send
}

/** What sends the `request` of `action`, whose rows are a resource's; the resource installed it. */
export function requestSender(action: string): SendRequest {
  if (installed === undefined)
    throw new TypeError(`"${action}" declares a \`request\`, which a resource of \`defineResource\` sends.`)
  return installed
}
