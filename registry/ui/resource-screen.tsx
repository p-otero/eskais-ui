"use client"

import {
  refusalReason,
  ResourceAction,
  ResourceScreen,
  ServiceErrorKind,
  type Resource,
  type ResourceScreens,
  type ScreenComponent,
  type ServiceError,
} from "@eskais/app-sdk"
import { useResource, useResourceLayer } from "@eskais/app-sdk/react"
import type { ComponentType, ReactNode } from "react"

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { LoadingState } from "@/components/ui/loading-state"
import { isScreen } from "@/components/ui/resource-kit"

type ResourceRecordMissingProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  /** The session may not see the record, or the page. */
  forbidden?: boolean
  /** Why it may not, in place of nothing. */
  reason?: string | undefined
  error?: ServiceError | undefined
}

/** A record's page without its record: it doesn't exist, the session can't see it, or it couldn't be read. */
function ResourceRecordMissing<T, Id, F>({
  resource: resourceProp,
  forbidden = false,
  reason,
  error,
}: ResourceRecordMissingProps<T, Id, F>) {
  const { labels, resource } = useResourceLayer(resourceProp)
  const one = resource.label(1)
  const refused = forbidden || error?.kind === ServiceErrorKind.forbidden
  const why = refused || error?.kind === ServiceErrorKind.notFound ? reason : error?.message
  return (
    <Empty size="page" data-slot="resource-detail-missing">
      <EmptyHeader>
        <EmptyTitle>{refused ? labels.forbidden(one) : labels.notFound(one)}</EmptyTitle>
        {why === undefined || why === "" ? null : <EmptyDescription>{why}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  )
}

type OwnRecordScreenProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id
  screen: typeof ResourceScreen.detail | typeof ResourceScreen.edit
  component: ComponentType<{ resource: Resource<T, Id, F>; id: Id; row: T }>
}

function OwnRecordScreen<T, Id, F>({
  resource: resourceProp,
  id,
  screen,
  component: Own,
}: OwnRecordScreenProps<T, Id, F>) {
  const { labels, session, resource } = useResourceLayer(resourceProp)
  const editing = screen === ResourceScreen.edit
  const shown = resource.columns().flatMap((column) => (column.hidden ? [] : [column.key]))
  const { row, isLoading, error } = useResource(
    resource,
    id,
    editing ? {} : { paths: shown, refresh: { interval: resource.refresh.interval } },
  )
  if (isLoading) return <LoadingState label={labels.loading} />
  if (row === undefined) return <ResourceRecordMissing resource={resource} error={error} />
  if (resource.check(ResourceAction.get, row, { session }) !== true)
    return <ResourceRecordMissing resource={resource} forbidden />
  const refused = editing
    ? refusalReason(resource.check(ResourceAction.update, row, { session, notAllowed: labels.notAllowed }))
    : undefined
  if (refused !== undefined) return <ResourceRecordMissing resource={resource} forbidden reason={refused} />
  return <Own resource={resource} id={id} row={row} />
}

type OwnListScreenProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  component: ComponentType<{ resource: Resource<T, Id, F> }>
}

function OwnListScreen<T, Id, F>({ resource: resourceProp, component: Own }: OwnListScreenProps<T, Id, F>) {
  const { resource } = useResourceLayer(resourceProp)
  return <Own resource={resource} />
}

type ResourceOwnScreenProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  screen: ResourceScreen
  id?: Id | undefined
  /** The app's components; the resource's `routes` by default. */
  screens?: ResourceScreens<T, Id, F>
  /** The block's screen, where the app has none of its own. */
  children: ReactNode
}

function isRecordScreen(screen: ResourceScreen): screen is typeof ResourceScreen.detail | typeof ResourceScreen.edit {
  return screen === ResourceScreen.detail || screen === ResourceScreen.edit
}

/**
 * The app's own component for one of a resource's screens, with what the block's screen gives: for a record, it
 * mounts once the record is read and the session may see it (or edit it), with the record in `row`.
 */
function ResourceOwnScreen<T, Id, F>({
  resource,
  screen,
  id,
  screens: given,
  children,
}: ResourceOwnScreenProps<T, Id, F>) {
  const screens = given ?? resource.screens
  if (isRecordScreen(screen)) {
    const own: ScreenComponent<{ resource: Resource<T, Id, F>; id: Id; row: T }> | undefined = screens[screen]
    if (id === undefined || !isScreen<{ resource: Resource<T, Id, F>; id: Id; row: T }>(own)) return children
    return <OwnRecordScreen key={resource.idKey(id)} resource={resource} id={id} screen={screen} component={own} />
  }
  const own: ScreenComponent<{ resource: Resource<T, Id, F> }> | undefined = screens[screen]
  return isScreen<{ resource: Resource<T, Id, F> }>(own) ? (
    <OwnListScreen resource={resource} component={own} />
  ) : (
    children
  )
}

export { ResourceOwnScreen, ResourceRecordMissing }
export type { ResourceOwnScreenProps, ResourceRecordMissingProps }
