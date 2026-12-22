import type { Audit, AuditRecord } from "./audit.ts"

/**
 * Runs `run` and records how it ended: `done`, or the refusal, pending answer or failure `auditOutcomeOf` reads. With
 * `wait: false` it doesn't wait for the sink (a browser's write); a record that fails never fails the call.
 */
// Perf: it reaches the log through `audit`, so an app without one doesn't ship the log's code.
export function audited<Value>(
  audit: Audit | undefined,
  entry: Omit<AuditRecord, "outcome">,
  run: () => Promise<Value>,
  options?: { wait?: boolean },
): Promise<Value> {
  return audit ? audit.run(entry, run, options) : run()
}
