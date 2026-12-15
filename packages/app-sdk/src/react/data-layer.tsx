"use client"

import { QueryClient, QueryClientContext, QueryClientProvider } from "@tanstack/react-query"
import { createContext, use, useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import { createControllerScope, type ControllerScope } from "../controller/controller.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { createDialogQueue, type DialogQueue } from "../dialogs/dialogs.ts"
import { isString } from "../core/guards.ts"
import { refuse } from "../core/refusal.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { appLocale, localeOfCode, packageText, serverLocale } from "../i18n/app-locale.ts"
import type { AppLocales } from "../i18n/define-locales.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Session } from "../session/session.ts"
import type { SessionReadOptions } from "../backend/backend-session.ts"
import { assumeType } from "../core/assume.ts"
import type { ApprovalSource } from "../approval/approval.ts"
import type { Audit } from "../audit/audit.ts"
import type { AgentIdentity, AgentPermissions } from "../session/actor.ts"
import { useAppLocales, useShowLocale, useSwitchedLocale } from "./hooks/use-app-locale.ts"
import { useSessionReset } from "./hooks/use-session-reset.ts"
import { useSessionRevision } from "./hooks/use-session-revision.ts"
import { LocaleContext, type LocaleState } from "./locale.tsx"

export type DataLayerValue = {
  session: Session | undefined
  router: RouterAdapter | undefined
  labels: DataLabels
  preferences: PreferencesStore | undefined
  /** The language's BCP 47 code. */
  localeCode: string
  /** The app's language. Given only a code, the package's English words it and the code formats numbers and dates. */
  locale: Locale
  /** `timeZone`, else the `Locale`'s; `useFormat` falls back to `UTC`. */
  timeZone: string | undefined
  errors: Errors
  dialogs: DialogQueue
  /** Live `Controller` scope for this layer: tracks `useResourceList` and `useController` instances. */
  scope: ControllerScope
  /** Actions run through it: a call a rule covers waits for a person's approval. */
  approvals: ApprovalSource | undefined
  /** Actions and writes are recorded in it. */
  audit: Audit | undefined
  /** The agent that drives the page through its agent tools, and what it may do of what the person may. */
  agent: DataLayerAgent | undefined
}

/** An agent driving the page: its name in refusals and the audit log, and its attenuated permissions. */
export type DataLayerAgent = AgentIdentity & {
  permissions?: AgentPermissions | undefined
}

const DataLayerContext = createContext<DataLayerValue | null>(null)

export type DataLayerProps = {
  /** Default the client already provided, or a new one. Pass `server-data`'s so both share one cache. */
  client?: QueryClient
  session?: Session
  router?: RouterAdapter
  /**
   * The code the server resolved for the request, or a `Locale`. Default `locales`' current one, the enclosing
   * `LocaleProvider`'s, else the app's.
   */
  locale?: Locale | string
  /** The app's `defineLocales(…)`, when no `LocaleProvider` above holds it: the switcher's languages. */
  locales?: AppLocales
  /** Used when the `Locale` carries none. */
  timeZone?: string
  preferences?: PreferencesStore
  /** Default `defineErrors()`. */
  errors?: Errors
  /** Optional `ControllerScope` for atomic resets and settlement checks across this layer. */
  scope?: ControllerScope
  /**
   * The app's `defineApprovals(…)`: actions run through it, and the approval inbox reads it. `restApprovals(…)` when
   * the backend holds the calls: the inbox reads it, and a held call answers as waiting.
   */
  approvals?: ApprovalSource
  /** The app's `defineAudit(…)`: actions and writes from this layer are recorded in it. */
  audit?: Audit
  /**
   * The agent that drives the page through its agent tools (`ResourceActionAgent`, …): they act as it for the
   * person, with at most `permissions`. Default an agent named by the catalog's `governance.agent`, unattenuated.
   */
  agent?: DataLayerAgent
  children: ReactNode
}

const defaultErrors = defineErrors()

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false }, mutations: { retry: false } },
  })
}

function localeIn(given: Locale | string, known: readonly Locale[] | undefined): Locale {
  if (!isString(given)) return given
  return known?.find((locale) => locale.code === given) ?? localeOfCode(given)
}

export function DataLayer({
  client,
  session: given,
  router,
  preferences,
  locale: ownLocale,
  locales,
  timeZone,
  errors,
  scope: givenScope,
  approvals,
  audit,
  agent,
  children,
}: DataLayerProps) {
  const parent = use(LocaleContext)
  const fromStore = useAppLocales(locales, isString(ownLocale) ? ownLocale : ownLocale?.code)
  const fallback = useSyncExternalStore(appLocale.subscribe, appLocale.get, serverLocale)
  const existing = use(QueryClientContext)
  const [own] = useState(() => client ?? existing ?? newClient())
  const [dialogs] = useState(createDialogQueue)
  const [ownScope] = useState(createControllerScope)
  const scope = givenScope ?? ownScope
  const session = useSessionRevision(given)
  useSessionReset(client ?? existing ?? own, session)
  const i18n =
    fromStore ??
    (ownLocale === undefined
      ? (parent?.locale ?? fallback)
      : localeIn(ownLocale, locales?.available() ?? parent?.locales))
  const code = i18n.code
  const ownsLocale = fromStore !== undefined || ownLocale !== undefined
  useShowLocale(ownsLocale ? i18n : undefined)
  const zone = timeZone ?? i18n.timeZone ?? (ownsLocale ? undefined : parent?.timeZone)
  const value = useMemo<DataLayerValue>(
    () => ({
      session,
      router,
      labels: dataLabelsOf(i18n),
      preferences,
      localeCode: code,
      locale: i18n,
      timeZone: zone,
      errors: errors ?? defaultErrors,
      dialogs,
      scope,
      approvals,
      audit,
      agent,
    }),
    [session, router, preferences, code, i18n, zone, errors, dialogs, scope, approvals, audit, agent],
  )
  const noLocaleSwitch = useCallback(
    (next: string) => refuse(packageText("language.unsupported", { code: next }, i18n)),
    [i18n],
  )
  const latest = useSwitchedLocale(i18n)
  const switchOwn = latest.switched
  const setOwn = useCallback(
    (next: string) => {
      const answer = locales ? locales.set(next) : noLocaleSwitch(next)
      if (answer === true && locales) switchOwn(locales.current())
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

export function useDataLayer(): DataLayerValue {
  const value = use(DataLayerContext)
  if (!value) throw new Error("App SDK hooks and components need a <DataLayer> above them.")
  return value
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

function gendered(layer: DataLayerValue, { gender, key }: Worded): DataLabels {
  const { labels, locale } = layer
  if (gender === undefined && key === undefined) return labels
  return dataLabelsOf(locale, gender, key)
}

type Localizable<Value> = { in(locale: Locale | undefined): Value }

/**
 * Given a resource, `{gender, select, …}` messages agree with it, and a text under `resources.<key>` in the catalog
 * (`resources.tasks.notFound`) words it for that resource.
 */
export function useLabels(resource?: Localizable<Worded>): DataLabels {
  const layer = useDataLayer()
  return resource ? gendered(layer, resource.in(layer.locale)) : layer.labels
}

export function useLocalized<Value extends Localizable<Value>>(value: Value): Value {
  return value.in(useDataLayer().locale)
}

/** The `DataLayer` for a block about one resource: the resource in its locale, and the texts in its gender. */
export function useResourceLayer<Value extends Localizable<Value> & Worded>(
  resource: Value,
): DataLayerValue & { resource: Value } {
  const layer = useDataLayer()
  const localized = resource.in(layer.locale)
  return { ...layer, labels: gendered(layer, localized), resource: localized }
}
