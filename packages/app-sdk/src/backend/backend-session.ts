import { defineAction, type Action } from "../action/action.ts"
import { ErrorReason, ServiceErrorKind, ValueType } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { ServiceFailure, toServiceError, type ServiceError } from "../core/errors.ts"
import type { Reauthenticate } from "../errors/define-errors.ts"
import { msg } from "../i18n/locale.ts"
import { endSession, SessionEndReason } from "../session/session-end.ts"
import { createBackendClient, type Backend } from "./backend.ts"
import { signInHref } from "./next-path.ts"

export type SignInInput = { email: string; password?: string | undefined }

/** The codes a sign-in failure carries, which `signInErrors` words. */
export const SignInCode = {
  invalidCredentials: "invalid_credentials",
  unknownEmail: "unknown_email",
  required: "required",
} as const
export type SignInCode = (typeof SignInCode)[keyof typeof SignInCode]

export type BackendSessionOptions<User, Input> = {
  /** `/api/session` by default: `GET` reads it, `POST` signs in, `DELETE` signs out. */
  path?: string
  /** The browser's, on the page's own origin, by default. The server passes its own to `read`. */
  backend?: Backend
  /** The user in a `GET` or `POST` answer: its `user` by default. */
  user?: (body: unknown) => User | null | undefined
  /** Over the `GET`; `null` for nobody. */
  read?: (backend: Backend, signal?: AbortSignal) => Promise<User | null>
  /** Over the `POST` of the input. */
  signIn?: (input: Input, backend: Backend, context: CallContext) => Promise<User>
  /** Over the `DELETE`. */
  signOut?: (backend: Backend, context: CallContext) => Promise<void>
  /** `/sign-in` by default. */
  signInPath?: string
  /** Where `reauthenticate` goes, as `signInPath?next=…`; a full page load by default, which drops every cache. */
  onExpired?: (href: string) => void
}

export type BackendSession<User, Input = SignInInput> = {
  readonly path: string
  readonly signInPath: string
  /**
   * The signed-in user, or `null` on a 401. Any other failure rejects. On the server, pass the backend that forwards
   * the request's cookie.
   */
  read(backend?: Backend, signal?: AbortSignal): Promise<User | null>
  /** Resolves with the user. A 401 or 403 rejects as a validation failure coded `invalid_credentials`, never a session end. */
  readonly signIn: Action<unknown, Input, User>
  /** Runs `endSession("logout")` first, so drafts flush and leases go back; a 401 counts as signed out already. */
  readonly signOut: Action<unknown, void, void>
  /**
   * For `defineErrors({ reauthenticate })`: a 401 or an expired session on any call ends the session and opens the
   * sign-in page with `next` set to the page the person was on. Resolves `false`, so the call fails.
   */
  readonly reauthenticate: Reauthenticate
}

const signedOutStatuses = new Set([401])
const refusedStatuses = new Set([401, 403])

function statusOf(error: unknown) {
  return toServiceError(error).status
}

type SessionBody<User> = { user?: User | null } | undefined

function asRefusedSignIn(error: unknown): unknown {
  const failure = toServiceError(error)
  if (failure.status === undefined || !refusedStatuses.has(failure.status)) return error
  const refused: ServiceError = {
    ...failure,
    kind: ServiceErrorKind.validation,
    reason: ErrorReason.validation,
    code: failure.code ?? SignInCode.invalidCredentials,
    retryable: false,
  }
  return new ServiceFailure(refused)
}

function browserPage() {
  if (typeof window === ValueType.undefined) return undefined
  return window.location
}

function goToSignIn(href: string) {
  browserPage()?.assign(href)
}

/**
 * A session the backend owns behind a cookie: `GET` reads it, `POST { email }` signs in, `DELETE` signs out, at
 * `/api/session` unless `path` says otherwise.
 */
export function backendSession<User, Input = SignInInput>(
  options: BackendSessionOptions<User, Input> = {},
): BackendSession<User, Input> {
  const path = options.path ?? "/api/session"
  const signInPath = options.signInPath ?? "/sign-in"
  const client = options.backend ?? createBackendClient()
  const userOf = async (answer: Promise<SessionBody<User>>) => {
    const body = await answer
    return (options.user ? options.user(body) : body?.user) ?? null
  }

  async function read(backend: Backend = client, signal?: AbortSignal): Promise<User | null> {
    if (options.read) return options.read(backend, signal)
    try {
      return await userOf(backend.get<SessionBody<User>>(path, { signal }))
    } catch (error) {
      const status = statusOf(error)
      if (status !== undefined && signedOutStatuses.has(status)) return null
      throw error
    }
  }

  async function postSignIn(input: Input, context: CallContext): Promise<User> {
    if (options.signIn) return options.signIn(input, client, context)
    const user = await userOf(client.post<SessionBody<User>>(path, input, { signal: context.signal }))
    if (user === null)
      throw new ServiceFailure(toServiceError({ status: 401, body: { code: SignInCode.invalidCredentials } }))
    return user
  }

  const signIn = defineAction<unknown, Input, User>({
    id: "session.signIn",
    label: msg("session.signIn"),
    run: async (_target, input, context) => {
      try {
        return await postSignIn(input, context)
      } catch (error) {
        throw asRefusedSignIn(error)
      }
    },
    success: false,
  })

  const signOut = defineAction<unknown, void, void>({
    id: "session.signOut",
    label: msg("session.signOut"),
    run: async (_target, _input, context) => {
      await endSession(SessionEndReason.logout)
      if (options.signOut) return options.signOut(client, context)
      try {
        await client.delete(path, { signal: context.signal })
      } catch (error) {
        const status = statusOf(error)
        if (status === undefined || !signedOutStatuses.has(status)) throw error
      }
    },
    success: false,
  })

  const reauthenticate: Reauthenticate = async () => {
    await endSession(SessionEndReason.expired)
    const page = browserPage()
    const here = page === undefined ? undefined : `${page.pathname}${page.search}`
    if (page?.pathname === signInPath) return false
    ;(options.onExpired ?? goToSignIn)(signInHref(signInPath, here))
    return false
  }

  return { path, signInPath, read, signIn, signOut, reauthenticate }
}
