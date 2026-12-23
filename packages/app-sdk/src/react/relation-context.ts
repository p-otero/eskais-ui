import type { QueryClient } from "@tanstack/query-core"
import { isAllowed } from "../core/decision.ts"

import { ResourceAction } from "../core/constants.ts"
import { warnInDevelopment } from "../navigation/shortcuts.ts"
import type { RelationContext } from "../resource/relations.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { resourceDetailKey } from "./keys.ts"

/**
 * How `listWith` and `resolveRelations` read a row's related records in the browser: from the query cache first, each
 * record they fetch cached for the next reader, and none the session can't read.
 */
export function relationContext(
  client: QueryClient,
  session: Session | undefined,
): Required<Pick<RelationContext, "known" | "seed" | "warn" | "canRead">> {
  const scope = sessionScope(session)
  return {
    known: (target, id) => client.getQueryData(resourceDetailKey(target, id, scope)),
    seed: (target: AnyResource, record: unknown) => {
      client.setQueryData(resourceDetailKey(target, target.idKey(target.idOf(record)), scope), record)
    },
    warn: warnInDevelopment,
    canRead: (target) => isAllowed(target.check(ResourceAction.get, undefined, { session })),
  }
}
