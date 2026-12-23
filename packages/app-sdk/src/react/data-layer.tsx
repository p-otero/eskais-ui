"use client"

import { QueryClientContext, QueryClientProvider } from "@tanstack/react-query"
import { QueryClient } from "@tanstack/query-core"
import { createContext, use, useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import { createControllerScope, type ControllerScope } from "../controller/controller.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { createDialogQueue, type DialogQueue } from "../dialogs/dialogs.ts"
import { isString } from "../core/guards.ts"
import { deniedDecision, isAllowed } from "../core/decision.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { appLocale, localeOfCode, serverLocale } from "../i18n/app-locale.ts"
import { actionLabelsOf, dataLabelsOf } from "../i18n/labels.ts"
import type { LabelsOf } from "../i18n/define-labels.ts"
import { showScope } from "../i18n/locale-scopes.ts"
import { languageLabelsOf } from "../i18n/session-messages.ts"
import type { Locale } from "../i18n/locale.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import { localPreferences, type PreferencesStore } from "../preferences/stores.ts"
import { isServiceError } from "../core/service-error.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import { governanceOf, sessionBehind } from "../app/app-actor.ts"
import type { Session } from "../session/session.ts"
import type { AnyApp } from "../app/define-app.ts"
import { createSession } from "../session/session.ts"
import type { SessionReadOptions } from "../backend/backend-session.ts"
import { assumeType } from "../core/assume.ts"
import type { Audit } from "../audit/audit.ts"
import type { AgentIdentity, AgentPermissions } from "../session/actor.ts"
import { useAppLocales, useLatestLocale, useShowLocale, useSwitchedLocale } from "./hooks/use-app-locale.ts"
import { useHarnessLayer } from "./hooks/use-harness-layer.ts"
import { useRecordCheck } from "./hooks/use-record-check.ts"
import { useLayerUser, type MeState } from "./hooks/use-me.ts"
import { useMeNotice } from "./hooks/use-me-notice.ts"
import { SessionStatus } from "../core/constants.ts"
import { useSessionReset } from "./hooks/use-session-reset.ts"
import { useSessionRevision } from "./hooks/use-session-revision.ts"
import { LocaleContext, type LocaleState } from "./locale.tsx"
import type { Notify } from "./notice.ts"
import { createFeedback, type FeedbackStore } from "./feedback.ts"
import { useFeedbackRoute } from "./hooks/use-feedback-route.ts"

export type DataLayerValue = {
  /** The app the layer serves; `undefined` when it was given none, which acts as an open `defineApp()`. */
  app: AnyApp | undefined
  /** `app.as(user)`: who the screens act as. */
  session: Session | undefined
  router: RouterAdapter | undefined
  preferences: PreferencesStore | undefined
  /** The language's BCP 47 code. */
  localeCode: string
  /** The app's language. Given only a code, the package's English words it and the code formats numbers and dates. */
  locale: Locale
  /** `timeZone`, else the `Locale`'s; `useFormat` falls back to `UTC`. */
  timeZone: string | undefined
  errors: Errors
  dialogs: DialogQueue
  /** The page's notices: what `FeedbackRegion` shows, and where an action's toast goes. */
  feedback: FeedbackStore
  /** Live `Controller` scope for this layer: tracks `useResourceList` and `useController` instances. */
  scope: ControllerScope
  /** Actions and writes are recorded in it. */
  audit: Audit | undefined
  /** The agent that drives the page through its agent tools, and what it may do of what the person may. */
  agent: DataLayerAgent | undefined
  /** Whether who it acts as is known: `loading` while the app's `me()` hasn't answered, `failed` with a retry. */
  me: MeState
}

/** An agent driving the page: its name in refusals and the audit log, and its attenuated permissions. */
export type DataLayerAgent = AgentIdentity & {
  permissions?: AgentPermissions | undefined
}

const DataLayerContext = createContext<DataLayerValue | null>(null)

export type DataLayerProps = {
  /**
   * Default the client already provided, or a new one: 30 s fresh, no refetch on focus, two retries of a read that may
   * succeed again (a network failure, a 5xx, a 429), none of a write. Pass `server-data`'s so both share one cache.
   */
  client?: QueryClient
  /** The app's `defineApp(…)`: its resources, actions, languages and audit log. Default an app of its own. */
  app?: AnyApp
  /**
   * Who is signed in: the screens act as `app.as(user)`, `null` is anonymous. Without it, the app's `me()` once it
   * answers (`GET /me`); until then every check is `unknown`, and a failure stays `unknown` with a retry (`useMe`).
   */
  user?: unknown
  /** The active tenant's id (`defineTenant`): it scopes every cached read, draft, saved view and job. */
  tenant?: string | undefined
  router?: RouterAdapter
  /**
   * The code the server resolved for the request, or a `Locale`. Default the app's current language, the enclosing
   * `LocaleProvider`'s, else the package's English.
   */
  locale?: Locale | string
  /** Used when the `Locale` carries none. */
  timeZone?: string
  /** Where columns, blocks and favourites are kept: a store, or a name for one in the browser's `localStorage`. */
  preferences?: PreferencesStore | string
  /** Default `defineErrors()`. */
  errors?: Errors
  /** Optional `ControllerScope` for atomic resets and settlement checks across this layer. */
  scope?: ControllerScope
  /** Actions and writes from this layer are recorded in it. Default the app's `audit`. */
  audit?: Audit
  /**
   * The agent that drives the page through its agent tools (`ResourceActionAgent`, …): they act as it for the
   * person, with at most `permissions`. Default an agent named by the catalog's `governance.agent`, unattenuated.
   */
  agent?: DataLayerAgent
  /** Shows a toast: the app's `toast`. Without it an action's toast shows in the `FeedbackRegion`. */
  notify?: Notify
  children: ReactNode
}

const defaultErrors = defineErrors()

const readRetries = 2

function newClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failures, error) => failures < readRetries && (!isServiceError(error) || error.retryable),
      },
      mutations: { retry: false },
    },
  })
}

function localeIn(given: Locale | string, known: readonly Locale[] | undefined): Locale {
  if (!isString(given)) return given
  return known?.find((locale) => locale.code === given) ?? localeOfCode(given)
}

export function DataLayer({
  client,
  app,
  user: givenUser,
  tenant,
  router,
  preferences,
  locale: ownLocale,
  timeZone,
  errors,
  scope: givenScope,
  audit = app?.audit,
  agent,
  notify,
  children,
}: DataLayerProps) {
  const locales = app?.locales
  const existing = use(QueryClientContext)
  const [own] = useState(() => client ?? existing ?? newClient())
  const read = useLayerUser(givenUser, app, client ?? existing ?? own)
  const user = read.user ?? null
  const { status } = read.me
  const given = useMemo(() => {
    const scoped = tenant === undefined ? {} : { tenant }
    const known = app === undefined ? createSession({ user, ...scoped }) : sessionBehind(app.as(user, scoped))
    return status === SessionStatus.answered ? known : { ...known, status }
  }, [app, user, tenant, status])
  const parent = use(LocaleContext)
  const fromStore = useAppLocales(locales, isString(ownLocale) ? ownLocale : ownLocale?.code)
  const fallback = useSyncExternalStore(appLocale.subscribe, appLocale.get, serverLocale)
  const store = useMemo(() => (isString(preferences) ? localPreferences(preferences) : preferences), [preferences])
  const [dialogs] = useState(createDialogQueue)
  const [feedback] = useState(createFeedback)
  useFeedbackRoute(feedback, notify)
  const [ownScope] = useState(createControllerScope)
  const scope = givenScope ?? ownScope
  const session = useSessionRevision(given)
  useSessionReset(client ?? existing ?? own, session, given)
  useHarnessLayer(scope, client ?? existing ?? own, dialogs)
  useRecordCheck(client ?? existing ?? own)
  const i18n = useLatestLocale(
    fromStore ??
      (ownLocale === undefined
        ? (parent?.locale ?? fallback)
        : localeIn(ownLocale, locales?.available() ?? parent?.locales)),
  )
  const code = i18n.code
  const ownsLocale = fromStore !== undefined || ownLocale !== undefined
  useShowLocale(ownsLocale ? i18n : undefined)
  const zone = timeZone ?? i18n.timeZone ?? (ownsLocale ? undefined : parent?.timeZone)
  useMeNotice(feedback, read.me, actionLabelsOf(i18n))
  const value = useMemo<DataLayerValue>(
    () => ({
      app,
      session,
      router,
      preferences: store,
      localeCode: code,
      locale: i18n,
      timeZone: zone,
      errors: errors ?? defaultErrors,
      dialogs,
      feedback,
      scope,
      audit,
      agent,
      me: read.me,
    }),
    [app, session, router, store, code, i18n, zone, errors, dialogs, feedback, scope, audit, agent, read.me],
  )
  const noLocaleSwitch = useCallback((next: string) => deniedDecision(languageLabelsOf(i18n).unsupported(next)), [i18n])
  const latest = useSwitchedLocale(i18n)
  const switchOwn = latest.switched
  const setOwn = useCallback(
    (next: string) => {
      const answer = locales ? locales.set(next) : noLocaleSwitch(next)
      if (isAllowed(answer) && locales) switchOwn(locales.current())
      return answer
    },
    [locales, noLocaleSwitch, switchOwn],
  )
  const setLocale = locales ? setOwn : (parent?.setLocale ?? noLocaleSwitch)
  const current = parent && !ownsLocale ? parent.current : latest.current
  const inherited = parent?.locales
  const available = useMemo(() => (locales ? locales.available() : (inherited ?? [i18n])), [locales, inherited, i18n])
  const localeState = useMemo<LocaleState>(
    () => ({ code, locale: i18n, current, timeZone: zone, locales: available, setLocale }),
    [code, i18n, current, zone, available, setLocale],
  )
  const content = (
    <DataLayerContext value={value}>
      <LocaleContext value={localeState}>{children}</LocaleContext>
    </DataLayerContext>
  )
  if (existing && client === undefined) return content
  return <QueryClientProvider client={client ?? own}>{content}</QueryClientProvider>
}

/** `undefined` outside a `DataLayer`. */
export function useOptionalDataLayer(): DataLayerValue | undefined {
  return use(DataLayerContext) ?? undefined
}

const standalone = new WeakMap<object, DataLayerValue>()
const readyMe: MeState = { status: SessionStatus.answered, error: undefined, retry: () => undefined }
const anonymous = {}

function standaloneLayer(me: Session | undefined): DataLayerValue {
  const key = me ?? anonymous
  const known = standalone.get(key)
  if (known) return known
  const locale = appLocale.get()
  const made: DataLayerValue = {
    app: undefined,
    session: me === undefined ? createSession({ user: null }) : sessionBehind(me),
    router: undefined,
    preferences: undefined,
    localeCode: locale.code,
    locale,
    timeZone: locale.timeZone,
    errors: defaultErrors,
    dialogs: createDialogQueue(),
    feedback: createFeedback(),
    scope: createControllerScope(),
    audit: me === undefined ? undefined : governanceOf(me).audit,
    agent: undefined,
    me: readyMe,
  }
  standalone.set(key, made)
  return made
}

/**
 * The enclosing `DataLayer`, or outside one a layer of the package's defaults acting as `me`: `useAction(refund,
 * { as: app.as(user) })` runs with no providers. With no `ToastStack` its notices show nowhere: read the run's result.
 * Outside a `QueryClientProvider` there is no cache to refresh, so `client` is `undefined`.
 */
export function useLayerOf(me: Session | undefined): { layer: DataLayerValue; client: QueryClient | undefined } {
  const layer = use(DataLayerContext)
  const client = use(QueryClientContext)
  return { layer: layer ?? standaloneLayer(me), client }
}

export function useDataLayer(): DataLayerValue {
  const value = use(DataLayerContext)
  if (!value) throw new Error("App SDK hooks and components need a <DataLayer> above them.")
  return value
}

/**
 * Whether who the `DataLayer` acts as is known: `loading` until the app's `me()` answers (every check is `unknown`
 * and every read waits meanwhile), `failed` with its `error` and a `retry`, else `answered`.
 */
export function useMe(): MeState {
  return useDataLayer().me
}

/** An account whose user type `useSession` takes: `backendSession<User>()`, or any that reads a `User`. */
export type SessionAccount<User> = { read(options?: SessionReadOptions): Promise<User | null> }

/**
 * The `DataLayer`'s session. Its `user` is typed by the account it came from (`useSession(account)`, the
 * `backendSession<User>()` the app signs in with) or by `useSession<User>()`; `unknown` without either.
 */
export function useSession<User = unknown>(account?: SessionAccount<User>): Session<User> | undefined {
  void account
  // Workaround: the DataLayer holds one session of the app's user type, which its context can't carry as a type.
  return assumeType<Session<User> | undefined>(useDataLayer().session)
}

type Worded = { gender: string | undefined; key?: string }

type Localizable<Value> = {
  in(locale: Locale | undefined): Value
  readonly "~catalog"?: CatalogPlace
}

/**
 * A feature's labels in the layer's language: `useLabels(dataLabelsOf)`, `useLabels(historyLabelsOf, resource)`.
 * Given a resource, `{gender, select, …}` messages agree with it, and a text under `resources.<key>` in the catalog
 * (`resources.tasks.notFound`) words it for that resource.
 */
export function useLabels<Labels>(part: LabelsOf<Labels>, resource?: Localizable<Worded>): Labels {
  const { locale } = useDataLayer()
  if (!resource) return part(locale)
  const { gender, key } = resource.in(locale)
  return part(locale, gender, key)
}

// Workaround: React reports a component that waited and then renders without `use`, and `use` on a promise, even a
// settled one, makes a test's `act` hold every effect. So only a language whose words were waited for keeps it.
const waitedFor = new WeakMap<object, Promise<void>>()

/** The nearest `Suspense` shows until the layer's language has the words of `scopes`. */
export function useScopeWords(layer: DataLayerValue | undefined, scopes: readonly string[]): void {
  const waits = scopes.map((scope) => showScope(layer?.locale, scope))
  const from = layer?.locale?.scopes
  if (from === undefined) return
  const words = waits.find((wait) => wait !== undefined) ?? waitedFor.get(from)
  if (words === undefined) return
  waitedFor.set(from, words)
  use(words)
}

/**
 * `value` worded in the layer's language. While the words it loads with are on their way the nearest `Suspense` shows,
 * so the first render is in the reader's language.
 */
export function useLocalized<Value extends Localizable<unknown>>(value: Value): Value {
  const layer = useDataLayer()
  const scope = value["~catalog"]?.scope
  useScopeWords(layer, scope === undefined ? [] : [scope])
  // Workaround: `in` answers a copy of the whole value; a resource's type says only the part every resource has.
  return assumeType<Value>(value.in(layer.locale))
}

/** The `DataLayer` for a block about one resource: the resource in its locale, and the texts in its gender. */
export function useResourceLayer<Value extends Localizable<unknown> & Worded>(
  resource: Value,
): DataLayerValue & { resource: Value; labels: DataLabels } {
  const layer = useDataLayer()
  const localized = useLocalized(resource)
  return { ...layer, labels: dataLabelsOf(layer.locale, localized.gender, localized.key), resource: localized }
}
