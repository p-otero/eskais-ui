import { defineAction, type Action } from "../action/action.ts"
import { ErrorReason, ServiceErrorKind, ValueType } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import { ServiceFailure, toServiceError, type ServiceError } from "../core/errors.ts"
import type { Reauthenticate } from "../errors/define-errors.ts"
import { msg } from "../i18n/locale.ts"
import {
  announceSessionEnd,
  endSession,
  expireSession,
  SessionEndReason,
  shareSessionEnd,
} from "../session/session-end.ts"
import { branded, InstanceKind } from "../core/brand.ts"
import type { TabChannelLike } from "../session/tab-channel.ts"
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
  /**
   * Where an expired or ended session goes, as `signInPath` (with `?next=…` once expired); a full page load by default,
   * which drops every cache.
   */
  onExpired?: (href: string) => void
  /** For `attach`: a name separates apps on one origin. */
  crossTab?: { name?: string; channel?: TabChannelLike }
}

/** On the server, `backend` forwards the request's cookie. */
export type SessionReadOptions = { backend?: Backend | undefined; signal?: AbortSignal | undefined }

const isBackend = (value: unknown): value is Backend => isRecord(value) && isFunction(value.get)

export type BackendSession<User, Input = SignInInput> = {
  readonly path: string
  readonly signInPath: string
  /**
   * The signed-in user, or `null` on a 401. Any other failure rejects. On the server, pass the backend that forwards
   * the request's cookie.
   */
  /** @deprecated Pass `{ backend, signal }`. */
  read(backend: Backend, signal?: AbortSignal): Promise<User | null>
  read(options?: SessionReadOptions): Promise<User | null>
  /** Resolves with the user. A 401 or 403 rejects as a validation failure coded `invalid_credentials`, never a session end. */
  readonly signIn: Action<unknown, Input, User>
  /**
   * Runs `endSession("logout")` first, so drafts flush and leases go back; a 401 counts as signed out already. Then
   * tells the other tabs.
   */
  readonly signOut: Action<unknown, void, void>
  /**
   * For `defineErrors({ reauthenticate })`: a 401 or an expired session on any call ends the session and opens the
   * sign-in page with `next` set to the page the person was on. Resolves `false`, so the call fails.
   */
  readonly reauthenticate: Reauthenticate
  /** For a session the backend revoked without a failed call: `expireSession()`, then the sign-in page with `next`. */
  expire(): Promise<void>
  /** Follows a sign-out or an expiry in another tab of the app to the sign-in page. Returns the detach. */
  attach(): () => void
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

  async function read(given?: SessionReadOptions | Backend, legacySignal?: AbortSignal): Promise<User | null> {
    const { backend = client, signal = legacySignal } = isBackend(given) ? { backend: given } : (given ?? {})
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
    requires: false,
    run: async (_target, input, context) => {
      try {
        return await postSignIn(input, context)
      } catch (error) {
        throw asRefusedSignIn(error)
      }
    },
    success: false,
  })

  async function deleteSession(context: CallContext) {
    if (options.signOut) return options.signOut(client, context)
    try {
      await client.delete(path, { signal: context.signal })
    } catch (error) {
      const status = statusOf(error)
      if (status === undefined || !signedOutStatuses.has(status)) throw error
    }
  }

  const signOut = defineAction<unknown, void, void>({
    id: "session.signOut",
    label: msg("session.signOut"),
    requires: false,
    run: async (_target, _input, context) => {
      await endSession(SessionEndReason.logout)
      await deleteSession(context)
      announceSessionEnd(SessionEndReason.logout)
    },
    success: false,
  })

  function toSignIn(reason: SessionEndReason) {
    const page = browserPage()
    if (page?.pathname === signInPath) return
    const here =
      page === undefined || reason !== SessionEndReason.expired ? undefined : `${page.pathname}${page.search}`
    ;(options.onExpired ?? goToSignIn)(signInHref(signInPath, here))
  }

  async function expire() {
    await expireSession()
    toSignIn(SessionEndReason.expired)
  }

  const reauthenticate: Reauthenticate = async () => {
    await expire()
    return false
  }

  const attach = () => shareSessionEnd({ ...options.crossTab, onOtherTab: toSignIn })

  return branded(
    { path, signInPath, read, signIn, signOut, reauthenticate, expire, attach },
    InstanceKind.backendSession,
  )
}
