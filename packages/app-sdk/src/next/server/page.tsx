import { dehydrate, QueryClient } from "@tanstack/react-query"
import { notFound, redirect } from "next/navigation"
import { cache, type ReactNode } from "react"

import { ResourceScreen } from "../../core/constants.ts"
import { isFunction, isString } from "../../core/guards.ts"
import { dataLabelsEn, type DataLabels } from "../../core/data-labels.ts"
import { dataLabelsOf } from "../../i18n/labels.ts"
import type { Locale } from "../../i18n/locale.ts"
import { screenUse, type Nav } from "../../navigation/nav.ts"
import type { AnyResource } from "../../resource/resource.ts"
import type { Session } from "../../session/session.ts"
import type { ViewOptions } from "../../view/view.ts"
import { isSegments, navScreen, pathOfParams, resourceScreen, type NextScreen, type RouteParams } from "../screen.ts"
import { ScreenHydration } from "../screen-hydration.tsx"
import { prefetchScreen, type AnyService } from "./prefetch.ts"

export type SearchParams = Record<string, string | readonly string[] | undefined>

/** The props Next.js passes a page; `params` holds the catch-all's segments. */
export type NextPageProps = {
  params: Promise<RouteParams>
  searchParams: Promise<SearchParams>
}

export type NextMetadata = { title?: string }

export type NextPageOptions = {
  /** The client component that draws the screen (`NavPage` or `ResourcePage` inside a `"use client"` file). */
  render: (screen: NextScreen) => ReactNode
  /** The request's session, as `nextSession(…)` gives it; services get it in their `CallContext`. */
  session?: () => Session | undefined | Promise<Session | undefined>
  /** Services that answer on the server, by resource key, when the resources' own call the backend over HTTP. */
  services?: Readonly<Record<string, AnyService>>
  /** The view options the client screen gives each resource (scopes, base filter, page size). */
  view?: (resource: AnyResource) => ViewOptions<unknown> | undefined
  /** Where the app is mounted (`/admin`), as given to `useNextRouter`. */
  base?: string
  /**
   * The request's language, for the titles: a `Locale`, or a function that reads it per request, such as
   * `async () => fromNextIntl(await getTranslations("eskais"), { locale: await getLocale() })`.
   */
  locale?: Locale | (() => Locale | Promise<Locale>)
  /** @deprecated Use `locale`. The words of the default titles without one: `dataLabelsEn` by default. */
  labels?: DataLabels
  /** A screen's title, instead of the resource's label, "New …", the record's title or "Edit …". */
  title?: (screen: NextScreen, row: unknown) => string | undefined
  /** The request's query client; by default a new one per request (React's `cache`). */
  client?: () => QueryClient
}

export type NextPage = {
  /** The page component: `export default page.Page`. */
  Page: (props: NextPageProps) => Promise<ReactNode>
  /** `export const generateMetadata = page.generateMetadata`: the screen's title, from the same fetch as the page. */
  generateMetadata: (props: NextPageProps) => Promise<NextMetadata>
}

const requestClient = cache(
  () =>
    new QueryClient({
      defaultOptions: { queries: { staleTime: 60_000, retry: false } },
    }),
)

function searchOf(params: SearchParams) {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) continue
    for (const entry of isSegments(value) ? value : [value]) query.append(name, entry)
  }
  const text = query.toString()
  return text === "" ? "" : `?${text}`
}

function defaultTitle(screen: NextScreen, row: unknown, labels: DataLabels, locale: Locale | undefined) {
  const resource = screen.resource.in(locale)
  const one = resource.label(1)
  const named = row === undefined ? one : resource.title(row)
  if (screen.screen === ResourceScreen.list) return resource.label(2)
  if (screen.screen === ResourceScreen.create) return resource.createLabel ?? labels.create(one)
  if (screen.screen === ResourceScreen.edit) return `${labels.edit} ${named}`
  return named
}

type Resolved = NextScreen | { home: string | undefined } | undefined

function screenPage(resolve: (params: RouteParams) => Resolved, options: NextPageOptions): NextPage {
  const clientOf = options.client ?? requestClient
  const localeOf = () => (isFunction(options.locale) ? options.locale() : options.locale)
  const base = (options.base ?? "").replace(/\/+$/u, "")

  async function load(props: NextPageProps) {
    const screen = resolve(await props.params)
    if (screen && "home" in screen && screen.home !== undefined) redirect(`${base}${screen.home}`)
    if (!screen || "home" in screen) notFound()
    const session = await options.session?.()
    const client = clientOf()
    // Security: a screen the session may not open renders without its data; the browser's route guard says why.
    if (screen.resource.check(screenUse(screen.screen), undefined, session) !== true)
      return { screen, client, row: undefined }
    const result = await prefetchScreen(client, screen, {
      session,
      services: options.services,
      search: searchOf(await props.searchParams),
      view: options.view?.(screen.resource),
    })
    if (result.notFound) notFound()
    return { screen, client, row: result.row }
  }

  return {
    async Page(props) {
      const { screen, client } = await load(props)
      return <ScreenHydration state={dehydrate(client)}>{options.render(screen)}</ScreenHydration>
    },
    async generateMetadata(props) {
      const [{ screen, row }, locale] = await Promise.all([load(props), localeOf()])
      const gender = locale ? screen.resource.in(locale).gender : undefined
      const labels = locale && !options.labels ? dataLabelsOf(locale, gender) : (options.labels ?? dataLabelsEn)
      return { title: options.title?.(screen, row) ?? defaultTitle(screen, row, labels, locale) }
    },
  }
}

/**
 * One optional catch-all page (`app/(admin)/[[...path]]/page.tsx`) for every resource of the manifest: it fetches the
 * path's screen (list, `new`, a record, its `edit`) with the request's session and renders `render(screen)` already
 * hydrated. An unknown path or record is `notFound()`; the bare root redirects to the manifest's first page.
 */
export function navPage<Route>(nav: Nav<Route>, options: NextPageOptions): NextPage {
  return screenPage((params) => {
    const pathname = pathOfParams(params)
    return pathname === "/" ? { home: nav.visibleItems()[0]?.to } : navScreen(nav, pathname)
  }, options)
}

/**
 * A Next.js page for one resource. In an optional catch-all of its own (`app/customers/[[...slug]]/page.tsx`) it
 * reads the screen from the segments; in a folder per screen (`app/customers/[id]/edit/page.tsx`) give `screen`, and
 * the record's id comes from the `id` param.
 */
export function resourcePage(resource: AnyResource, options: NextPageOptions & { screen?: ResourceScreen }): NextPage {
  const fixed = options.screen
  return screenPage((params) => {
    if (fixed === undefined) return resourceScreen(resource, pathOfParams(params, resource.paths.list()))
    const raw = params.id
    const id = isSegments(raw) ? raw[0] : raw
    if (fixed === ResourceScreen.list) return resourceScreen(resource, resource.paths.list())
    if (fixed === ResourceScreen.create) return resourceScreen(resource, resource.paths.create())
    if (!isString(id)) return undefined
    const parsed: unknown = resource.parseId(id)
    const path = fixed === ResourceScreen.edit ? resource.paths.edit(parsed) : resource.paths.detail(parsed)
    return resourceScreen(resource, path)
  }, options)
}
