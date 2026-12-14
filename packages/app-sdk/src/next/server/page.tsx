import { dehydrate, QueryClient } from "@tanstack/react-query"
import { notFound, redirect } from "next/navigation"
import { cache, type ReactNode } from "react"

import { signInHref } from "../../backend/next-path.ts"
import { ResourceScreen } from "../../core/constants.ts"
import { isFunction, isString } from "../../core/guards.ts"
import type { DataLabels } from "../../core/data-labels.ts"
import { localeOr } from "../../i18n/app-locale.ts"
import { dataLabelsOf } from "../../i18n/labels.ts"
import type { Locale } from "../../i18n/locale.ts"
import { isApp, type AnyApp } from "../../app/define-app.ts"
import type { Nav } from "../../navigation/nav.ts"
import { screenUse } from "../../navigation/nav-places.ts"
import type { NavPlace } from "../../navigation/nav-places.ts"
import type { AnyResource } from "../../resource/resource.ts"
import type { Session } from "../../session/session.ts"
import type { ViewOptions } from "../../view/view.ts"
import { isSegments, pathOfParams, resourceScreen, type NextScreen, type RouteParams } from "../screen.ts"
import { ScreenHydration } from "../screen-hydration.tsx"
import { prefetchScreen, type AnyService } from "./prefetch.ts"
import { isSignedIn } from "./session-guard.ts"
import { requestTenant, tenantSession } from "./tenant.ts"
import { tenantOf } from "../../session/scope.ts"
import { TenantLocation, type AnyTenant } from "../../tenant/tenant.ts"

export type SearchParams = Record<string, string | readonly string[] | undefined>

export type NextPageProps = {
  params: Promise<RouteParams>
  searchParams: Promise<SearchParams>
}

export type NextMetadata = { title?: string }

export type NextPageOptions<Place extends NavPlace = NextScreen> = {
  render: (screen: Place) => ReactNode
  /** The app's `defineApp(…)`: its `tenant` and `services` when these options leave them out. */
  app?: AnyApp
  /** Services get it in their `CallContext`. With `tenant`, it gets the tenant the request names. */
  session?: (context: { tenant: string | undefined }) => Session | undefined | Promise<Session | undefined>
  /**
   * The app's `defineTenant(…)`: the page's tenant (its `[tenant]` param, its subdomain or the session's) must be one
   * the session belongs to, else `notFound()`; the prefetch reads in that tenant, and redirects stay in it.
   */
  tenant?: AnyTenant
  /** The route param that holds the tenant with a path location: `tenant` by default. */
  tenantParam?: string
  /**
   * A request without a signed-in `session` redirects here, with `next` set to the path asked for, whether or not a
   * screen has it.
   */
  signIn?: string
  /** By resource key; the resources' own otherwise. */
  services?: Readonly<Record<string, AnyService>>
  /** Must match the client screen's. */
  view?: (resource: AnyResource) => ViewOptions<unknown> | undefined
  /** As given to `useNextRouter`. */
  base?: string
  /** A function is read once per request. */
  locale?: Locale | (() => Locale | Promise<Locale>)
  /** `undefined` keeps the default title. A page of the manifest's own is titled by `nav.documentTitle`. */
  title?: (screen: NextScreen, row: unknown) => string | undefined
  /** A new one per request by default. */
  client?: () => QueryClient
}

export type NextPage = {
  Page: (props: NextPageProps) => Promise<ReactNode>
  /** Shares the page's fetch. */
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

type Resolved<Place> = Place | { home: string | undefined } | undefined

type ScreenRoute<Place> = {
  /** The path the route asks for, whether or not a screen has it. */
  pathname: (params: RouteParams) => string
  resolve: (params: RouteParams) => Resolved<Place>
}

type Manifest = Pick<Nav, "checkPath" | "documentTitle">

function screenPage<Place extends NavPlace>(
  route: ScreenRoute<Place>,
  options: NextPageOptions<Place>,
  nav?: Manifest,
): NextPage {
  const clientOf = options.client ?? requestClient
  // Perf: `Page` and `generateMetadata` share one load per request, so the screen is fetched once whatever the client.
  const requestLoads = cache(() => new Map<string, ReturnType<typeof loadScreen>>())
  const localeOf = () => (isFunction(options.locale) ? options.locale() : options.locale)
  const base = (options.base ?? "").replace(/\/+$/u, "")

  async function load(props: NextPageProps) {
    const params = await props.params
    const search = searchOf(await props.searchParams)
    const key = JSON.stringify([params, search])
    const loads = requestLoads()
    const known = loads.get(key)
    if (known) return known
    const loading = loadScreen(params, search)
    loads.set(key, loading)
    return loading
  }

  const tenant = options.tenant ?? options.app?.tenant
  const services = options.services ?? options.app?.services

  async function loadScreen(params: RouteParams, search: string) {
    const param = options.tenantParam ?? "tenant"
    const named = tenant ? await requestTenant(tenant, { params, param }) : undefined
    const given = await options.session?.({ tenant: named })
    const id = named ?? tenantOf(given)
    const at = (path: string) =>
      tenant?.location.kind === TenantLocation.path && id !== undefined
        ? `${base}${tenant.href(path, id)}`
        : `${base}${path}`
    // Security: before any answer about the path, so a signed-out request can't tell the app's paths from missing ones.
    if (options.signIn !== undefined && !isSignedIn(given))
      redirect(signInHref(options.signIn, at(`${route.pathname(params)}${search}`)))
    const screen = route.resolve(params)
    if (screen && "home" in screen && screen.home !== undefined) redirect(at(screen.home))
    if (!screen || "home" in screen) notFound()
    const member = tenant ? await tenantSession(tenant, given, id) : given
    // Security: a tenant the session doesn't belong to is a missing page, so its existence stays unknown.
    if (member === null) notFound()
    const session = member ?? given
    const client = clientOf()
    if (screen.resource === undefined) return { screen, client, row: undefined }
    // Security: a screen the session may not open renders without its data; the browser's route guard says why.
    if (screen.resource.check(screenUse(screen.screen), undefined, { session }) !== true)
      return { screen, client, row: undefined }
    const result = await prefetchScreen(client, screen, {
      session,
      tenant,
      services,
      search,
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
      const [{ screen, row }, given] = await Promise.all([load(props), localeOf()])
      const locale = localeOr(given)
      if (screen.resource === undefined) {
        const title = nav?.documentTitle(screen.pathname, locale)
        return title === undefined ? {} : { title }
      }
      const labels = dataLabelsOf(locale, screen.resource.in(locale).gender, screen.resource.key)
      return { title: options.title?.(screen, row) ?? defaultTitle(screen, row, labels, locale) }
    },
  }
}

/**
 * For an optional catch-all: the resources' screens and the manifest's own pages. An unknown path or record is
 * `notFound()`; the bare root redirects to the first page. Given the app (`defineApp`), it reads the app's nav, and its
 * tenant and services unless `options` name their own.
 */
export function navPage<Route>(source: Nav<Route> | AnyApp, options: NextPageOptions<NavPlace>): NextPage {
  return isApp(source) ? navScreenPage(source.nav, { app: source, ...options }) : navScreenPage(source, options)
}

function navScreenPage<Route>(nav: Nav<Route>, options: NextPageOptions<NavPlace>): NextPage {
  return screenPage<NavPlace>(
    {
      pathname: pathOfParams,
      resolve(params) {
        const pathname = pathOfParams(params)
        const place = nav.placeAt(pathname)
        return pathname === "/" && place === undefined ? { home: nav.visibleItems()[0]?.to } : place
      },
    },
    options,
    nav,
  )
}

function fixedScreenPath(resource: AnyResource, screen: ResourceScreen, params: RouteParams): string | undefined {
  if (screen === ResourceScreen.list) return resource.paths.list()
  if (screen === ResourceScreen.create) return resource.paths.create()
  const id = isSegments(params.id) ? params.id[0] : params.id
  if (!isString(id)) return undefined
  const parsed: unknown = resource.parseId(id)
  return screen === ResourceScreen.edit ? resource.paths.edit(parsed) : resource.paths.detail(parsed)
}

/** Without `screen` it reads the screen from a catch-all's segments; with it, the record's id from the `id` param. */
export function resourcePage(resource: AnyResource, options: NextPageOptions & { screen?: ResourceScreen }): NextPage {
  const fixed = options.screen
  const list = resource.paths.list()
  const pathOf = (params: RouteParams) =>
    fixed === undefined ? pathOfParams(params, list) : fixedScreenPath(resource, fixed, params)
  return screenPage(
    {
      pathname: (params) => pathOf(params) ?? list,
      resolve(params) {
        const pathname = pathOf(params)
        return pathname === undefined ? undefined : resourceScreen(resource, pathname)
      },
    },
    options,
  )
}
