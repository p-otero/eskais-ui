import type { SessionStatus } from "../core/constants.ts"
import type { Denial } from "../core/decision.ts"
import { hasFor, type Has } from "../permissions/permissions.ts"
import { actAs, type ActAsOptions, type Actor, type AgentIdentity } from "./actor.ts"

export interface Session<User = unknown> {
  user: User | null
  /**
   * `loading` while the app's `me()` hasn't answered and `failed` once it failed: every check is then `unknown`, never
   * a refusal, and every read waits for the answer, so the server is asked once, as whoever it is (as nobody once it
   * failed). Known (`answered`) when absent.
   */
  status?: SessionStatus | undefined
  /** The active tenant's id (`defineTenant`): it scopes every cached read, draft, saved view and job. */
  tenant?: string | undefined
  /** The bearer token REST services send: the app's `token`, or `app.as(user, { token })`'s on a server. */
  token?(): Promise<string | undefined>
  /** Whether the person holds a permission the server sent: their `permissions`, as `GET /me` answers. */
  has: Has
  subscribe?(listener: () => void): () => void
  /** Who acts, then whom each acts for: `[agent, person]` after `actAs`. Read it with `actorsOf`. */
  actors?: readonly Actor[] | undefined
  /** An agent's grant, after the person's permissions: set by `actAs`, asked by checks that skip the session. */
  attenuation?: ((use: string) => true | Denial) | undefined
  /** This session as `agent` acting for its user, with at most `permissions`: `actAs(session, agent, options)`. */
  actAs?(agent: AgentIdentity, options?: ActAsOptions): Session<User>
}

export type SessionOptions<User> = {
  user: User | null
  tenant?: string | undefined
  /** The permission names the person holds: the user's own `permissions` list by default. */
  permissions?: readonly string[] | undefined
  /** The app's permission names (`defineApp({ permissions })`): any other is never held. */
  declared?: Readonly<Record<string, string>> | undefined
  subscribe?: (listener: () => void) => () => void
}

function withActAs<User>(session: Session<User>): Session<User> {
  session.actAs = (agent, options) => actAs(session, agent, options)
  return session
}

export function createSession<User>(options: SessionOptions<User>): Session<User> {
  return withActAs({
    user: options.user,
    tenant: options.tenant,
    has: hasFor(
      options.permissions === undefined ? options.user : { permissions: options.permissions },
      options.declared,
    ),
    ...(options.subscribe ? { subscribe: options.subscribe } : {}),
  })
}
