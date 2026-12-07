"use client"

import { QueryClient, QueryClientContext, QueryClientProvider } from "@tanstack/react-query"
import { createContext, use, useMemo, useState, type ReactNode } from "react"

import type { DataLabels } from "../core/data-labels.ts"
import { createDialogQueue, type DialogQueue } from "../dialogs/dialogs.ts"
import { isString } from "../core/guards.ts"
import { refuse } from "../core/refusal.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Session } from "../session/session.ts"
import { useSessionReset } from "./hooks/use-session-reset.ts"
import { useSessionRevision } from "./hooks/use-session-revision.ts"
import { LocaleContext, type LocaleState } from "./locale.tsx"

export type DataLayerValue = {
  session: Session | undefined
  router: RouterAdapter | undefined
  labels: DataLabels
  preferences: PreferencesStore | undefined
  /** A BCP 47 code. */
  locale: string | undefined
  /** `undefined` when `DataLayer` got a code, not a `Locale`. */
  i18n: Locale | undefined
  /** `timeZone`, else the `Locale`'s; `useFormat` falls back to `UTC`. */
  timeZone: string | undefined
  errors: Errors
  dialogs: DialogQueue
}

const DataLayerContext = createContext<DataLayerValue | null>(null)

export type DataLayerProps = {
  /** Default the client already provided, or a new one. Pass `server-data`'s so both share one cache. */
  client?: QueryClient
  session?: Session
  router?: RouterAdapter
  /**
   * A BCP 47 code alone formats numbers and dates only, with `labels` for the words. Default the enclosing
   * `LocaleProvider`'s.
   */
  locale?: Locale | string
  /** Used when the `Locale` carries none. */
  timeZone?: string
  /** @deprecated Give `locale` a `Locale` instead: `dataLabelsEn`, `dataLabelsEs` or your own still work here. */
  labels?: DataLabels
  preferences?: PreferencesStore
  /** Default `defineErrors()`. */
  errors?: Errors
  children: ReactNode
}

const defaultErrors = defineErrors()

const noLocaleSwitch = () => refuse("the language is the DataLayer's `locale`; switch it with a <LocaleProvider>")

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false }, mutations: { retry: false } },
  })
}

function labelsFor(i18n: Locale | undefined, labels: DataLabels | undefined): DataLabels {
  if (labels) return labels
  if (i18n) return dataLabelsOf(i18n)
  throw new Error(
    "<DataLayer> needs a `locale` from defineLocale(…), a <LocaleProvider> above it, or the deprecated `labels`.",
  )
}

export function DataLayer({
  client,
  session: given,
  router,
  labels,
  preferences,
  locale: ownLocale,
  timeZone,
  errors,
  children,
}: DataLayerProps) {
  const parent = use(LocaleContext)
  const locale = ownLocale ?? parent?.i18n ?? parent?.code
  const existing = use(QueryClientContext)
  const [own] = useState(() => client ?? existing ?? newClient())
  const [dialogs] = useState(createDialogQueue)
  const session = useSessionRevision(given)
  useSessionReset(client ?? existing ?? own, session)
  const i18n = isString(locale) ? undefined : locale
  const code = isString(locale) ? locale : locale?.code
  const zone = timeZone ?? i18n?.timeZone ?? (ownLocale === undefined ? parent?.timeZone : undefined)
  const value = useMemo<DataLayerValue>(
    () => ({
      session,
      router,
      labels: labelsFor(i18n, labels),
      preferences,
      locale: code,
      i18n,
      timeZone: zone,
      errors: errors ?? defaultErrors,
      dialogs,
    }),
    [session, router, labels, preferences, code, i18n, zone, errors, dialogs],
  )
  const setLocale = parent?.setLocale ?? noLocaleSwitch
  const localeState = useMemo<LocaleState>(
    () => ({ code: code ?? "en", i18n, timeZone: zone, setLocale }),
    [code, i18n, zone, setLocale],
  )
  const content = (
    <DataLayerContext value={value}>
      <LocaleContext value={localeState}>{children}</LocaleContext>
    </DataLayerContext>
  )
  if (existing && client === undefined) return content
  return <QueryClientProvider client={client ?? own}>{content}</QueryClientProvider>
}

export function useDataLayer(): DataLayerValue {
  const value = use(DataLayerContext)
  if (!value) throw new Error("App SDK hooks and components need a <DataLayer> above them.")
  return value
}

export function useSession(): Session | undefined {
  return useDataLayer().session
}

function gendered(layer: DataLayerValue, gender: string | undefined): DataLabels {
  const { labels, i18n } = layer
  if (!i18n || gender === undefined || labels !== dataLabelsOf(i18n)) return labels
  return dataLabelsOf(i18n, gender)
}

type Localizable<Value> = { in(locale: Locale | undefined): Value }

/** Given a resource, `{gender, select, …}` messages agree with it. */
export function useLabels(resource?: Localizable<{ gender: string | undefined }>): DataLabels {
  const layer = useDataLayer()
  return resource ? gendered(layer, resource.in(layer.i18n).gender) : layer.labels
}

export function useLocalized<Value extends Localizable<Value>>(value: Value): Value {
  return value.in(useDataLayer().i18n)
}

/** The `DataLayer` for a block about one resource: the resource in its locale, and the texts in its gender. */
export function useResourceLayer<Value extends Localizable<Value> & { gender: string | undefined }>(
  resource: Value,
): DataLayerValue & { resource: Value } {
  const layer = useDataLayer()
  const localized = resource.in(layer.i18n)
  return { ...layer, labels: gendered(layer, localized.gender), resource: localized }
}
