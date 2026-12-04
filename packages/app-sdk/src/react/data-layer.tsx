"use client"

import { QueryClient, QueryClientContext, QueryClientProvider } from "@tanstack/react-query"
import { createContext, use, useMemo, useState, type ReactNode } from "react"

import type { DataLabels } from "../core/data-labels.ts"
import { createDialogQueue, type DialogQueue } from "../dialogs/dialogs.ts"
import { isString } from "../core/guards.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Session } from "../session/session.ts"
import { useSessionReset } from "./hooks/use-session-reset.ts"

export type DataLayerValue = {
  session: Session | undefined
  router: RouterAdapter | undefined
  labels: DataLabels
  preferences: PreferencesStore | undefined
  /** The BCP 47 code numbers and dates format with. */
  locale: string | undefined
  /** The messages resources and blocks read, when `DataLayer` got a `Locale`. */
  i18n: Locale | undefined
  /** The IANA zone dates show in: `timeZone`, else the `Locale`'s, else `UTC` in `useFormat`. */
  timeZone: string | undefined
  /** The error policy every resource call and action goes through. */
  errors: Errors
  /** The queue `useDialogs` adds to and `NavDialogs` draws. */
  dialogs: DialogQueue
}

const DataLayerContext = createContext<DataLayerValue | null>(null)

export type DataLayerProps = {
  /**
   * The app's TanStack Query client, the one `server-data`'s `DataProvider` uses too (`createDataClient()`), so
   * `Server…` and `Resource…` components share one cache. Without it, the client already provided, or a new one.
   */
  client?: QueryClient
  session?: Session
  router?: RouterAdapter
  /**
   * The language: a `Locale` from `defineLocale`, `fromNextIntl`, `fromI18next` or `fromIntl`, which words the blocks
   * and the resources' labels. A BCP 47 code alone only formats numbers and dates, with `labels` for the words.
   */
  locale?: Locale | string
  /** The IANA zone `useFormat` shows dates in, when the `Locale` carries none. Give it so server and browser agree. */
  timeZone?: string
  /** @deprecated Give `locale` a `Locale` instead: `dataLabelsEn`, `dataLabelsEs` or your own still work here. */
  labels?: DataLabels
  preferences?: PreferencesStore
  /**
   * The app's `defineErrors` policy: how errors classify, read and show, when calls retry and how an expired session
   * signs in again. `defineErrors()`'s defaults without it.
   */
  errors?: Errors
  children: ReactNode
}

const defaultErrors = defineErrors()

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false }, mutations: { retry: false } },
  })
}

function labelsFor(i18n: Locale | undefined, labels: DataLabels | undefined): DataLabels {
  if (labels) return labels
  if (i18n) return dataLabelsOf(i18n)
  throw new Error("<DataLayer> needs a `locale` from defineLocale(…) (or the deprecated `labels`).")
}

export function DataLayer({
  client,
  session,
  router,
  labels,
  preferences,
  locale,
  timeZone,
  errors,
  children,
}: DataLayerProps) {
  const existing = use(QueryClientContext)
  const [own] = useState(() => client ?? existing ?? newClient())
  const [dialogs] = useState(createDialogQueue)
  useSessionReset(client ?? existing ?? own, session)
  const i18n = isString(locale) ? undefined : locale
  const code = isString(locale) ? locale : locale?.code
  const zone = timeZone ?? i18n?.timeZone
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
  const content = <DataLayerContext value={value}>{children}</DataLayerContext>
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

/**
 * The generic texts. Given the resource they're about, messages with a `{gender, select, …}` agree with it
 * ("Nueva línea", "Nuevo pedido").
 */
export function useLabels(resource?: Localizable<{ gender: string | undefined }>): DataLabels {
  const layer = useDataLayer()
  return resource ? gendered(layer, resource.in(layer.i18n).gender) : layer.labels
}

/** A resource or an action with its texts in the `DataLayer`'s locale: `useLocalized(customers).label(2)`. */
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
