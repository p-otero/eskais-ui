import type { DocumentContext } from "./resource-paths.ts"

const requests = `**Every request is checked again.** The app hides and disables what a person may not do, for their convenience only. The backend decides from the signed-in session, never from what the app showed or sent. A request doesn't say whether an agent made it for the person: where that matters, give the agent credentials of its own.

**Permissions.** \`GET /me\` answers the person's \`permissions\`, by name; the app hides and disables controls from them. A row may carry \`can\`, by action key, with \`allowed\` and a \`reason\` worded for the person: the app shows that reason on the disabled control. Answer 401 when nobody is signed in, and 403 when the person may not, with why in \`detail\`, worded for them: the app shows it as it is. Answer 404 for a record they may not know exists.

**Pending.** A call that is accepted but not done (it waits for a person, a review, a queue) answers 202 with a \`Pending\` and its \`reason\`, and changes nothing yet. The app shows the reason and treats the call as neither done nor failed.`

const rows = `**Rows.** What a list leaves out for a person is left out of everything read from it: \`count\`, the totals of a page, an export, a search, and every aggregate. An \`AggregateResult\`'s \`value\`, \`count\`, \`groups\` and \`series\` cover only the rows that person could list, with the same filter and search; a field they may not read can't be aggregated, grouped, sorted or exported either. Answer 403 rather than a figure over rows they can't see.

**Files.** A \`GET\` with \`export\` answers 200 with the file only. A failure is a \`Problem\` with its own status and content type, so the app never saves it as the file.`

const tenants = `**Tenants.** A request names the tenant it's for. Check that the person belongs to it, and answer 403 when they don't. Read and write only that tenant's records: one of another tenant is a 404, as if it didn't exist. Take the tenant of what's created from the request, never from its body.`

const audit = `**The audit log.** An entry from the app is a claim: take its actor, tenant and time from the session and the clock, and record the writes the backend makes itself. Entries are never changed or deleted, and a person lists only those of their tenant.`

/** What the operations can't say one by one, as the document's description: who is checked, for what, and when. */
export function contractRules(context: DocumentContext, served: { me: boolean; audit: boolean }): string {
  return [
    requests,
    ...(context.source.tenant === undefined ? [] : [tenants]),
    rows,
    ...(served.audit ? [audit] : []),
  ].join("\n\n")
}
