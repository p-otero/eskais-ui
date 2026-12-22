import { AgentPolicy } from "../core/constants.ts"
import { actsAsAgent, actorsOf } from "../session/actor.ts"
import type { Session } from "../session/session.ts"
import type { ActionConfirmDef, ActionSpec } from "./action-options.ts"

/** Its `confirm`, the dialog a person's press opens: `{}` for `true`, nothing for `false` or none. */
export function declaredConfirm<T, I, R, E extends string | number>(
  options: ActionSpec<T, I, R, E>,
): ActionConfirmDef<T> | undefined {
  if (options.confirm === true) return {}
  return options.confirm === false ? undefined : options.confirm
}

/** What an agent may do with it: its `agent`, else `ask` when it confirms; `undefined` runs like a press. */
export function agentPolicyOf<T, I, R, E extends string | number>(
  options: ActionSpec<T, I, R, E>,
  declared: ActionConfirmDef<T> | undefined,
): AgentPolicy | undefined {
  return options.agent ?? (declared === undefined ? undefined : AgentPolicy.ask)
}

/** The agent acting in `session` when the action's `agent` is `never`: its name, for the refusal. */
export function barredAgent(policy: AgentPolicy | undefined, session: Session | undefined): string | undefined {
  if (policy !== AgentPolicy.never || !actsAsAgent(session)) return undefined
  return actorsOf(session)[0]?.name ?? ""
}
