"use client"

import { QueryClient, QueryClientContext, QueryClientProvider } from "@tanstack/react-query"
import { createContext, use, useMemo, useState, type ReactNode } from "react"

import type { DataLabels } from "../labels.ts"
import type { PreferencesStore } from "../preferences.ts"
import type { RouterAdapter } from "../router.ts"
import type { Session } from "../session.ts"

export type DataLayerValue = {
  session: Session | undefined
  router: RouterAdapter | undefined
  labels: DataLabels
  preferences: PreferencesStore | undefined
  /** Formats counts and dates; the page's language by default. */
  locale: string | undefined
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
  /** Every generic text: `dataLabelsEn`, `dataLabelsEs` or your own. */
  labels: DataLabels
  preferences?: PreferencesStore
  locale?: string
  children: ReactNode
}

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false }, mutations: { retry: false } },
  })
}

/** Provides the session, router, labels and query cache to every hook and `Resource…`/`Nav…` component. */
export function DataLayer({ client, session, router, labels, preferences, locale, children }: DataLayerProps) {
  const existing = use(QueryClientContext)
  const [own] = useState(() => client ?? existing ?? newClient())
  const value = useMemo<DataLayerValue>(
    () => ({ session, router, labels, preferences, locale }),
    [session, router, labels, preferences, locale],
  )
  const content = <DataLayerContext value={value}>{children}</DataLayerContext>
  if (existing && client === undefined) return content
  return <QueryClientProvider client={client ?? own}>{content}</QueryClientProvider>
}

/** The `DataLayer`'s values; throws outside one. */
export function useDataLayer(): DataLayerValue {
  const value = use(DataLayerContext)
  if (!value) throw new Error("App SDK hooks and components need a <DataLayer> above them.")
  return value
}

export function useSession(): Session | undefined {
  return useDataLayer().session
}

export function useLabels(): DataLabels {
  return useDataLayer().labels
}
