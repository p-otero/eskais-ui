import { icuEnglish } from "./icu-english.ts"

const agent = "Agent"
const someone = "Someone"
const onBehalf = "{agent} for {person}"
const readOnlyAgent = "{agent} acts for you read-only"
const notGranted = "{agent} wasn't granted {use} for you"

/** The part of `governanceEn` that names who acts, which a session words on its own. */
export const actorsEn = { agent, someone, onBehalf, readOnlyAgent, notGranted }

export const governanceEn = /* @__PURE__ */ icuEnglish({
  agent,
  someone,
  onBehalf,
  readOnlyAgent,
  notGranted,
  auditLog: "Audit log",
  auditEmpty: "No activity recorded.",
  auditNotListed: "This log is kept elsewhere and can't be read here.",
  outcome:
    "{outcome, select, done {Done} refused {Refused} failed {Failed} pending {Waiting for approval} other {Rejected}}",
  outcomeFilter: "Outcome",
  anyOutcome: "Any outcome",
  actorFilter: "Who",
  anyone: "Anyone",
  people: "People",
  agents: "Agents",
  searchLog: "Search the log",
  loadMore: "Load more",
  redacted: "Hidden",
  input: "Input",
})
