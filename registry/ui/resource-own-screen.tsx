"use client"

import {
  DecisionKind,
  ResourceAction,
  ServiceErrorKind,
  type Decision,
  type Resource,
  type ResourceScreens,
  type ScreenComponent,
  type ServiceError,
  type Session,
} from "@eskais/app-sdk"
import { dataLabelsOf, ScreenKind } from "@eskais/app-sdk"
import { pathsOf } from "@eskais/app-sdk/blocks"
import { useErrorText, useLabels, useResource, useResourceLayer } from "@eskais/app-sdk/react"
import type { ComponentType, ReactNode } from "react"

import { Empty, EmptyDescription, EmptyHeader, EmptySize, EmptyTitle } from "@/components/ui/empty"
import { ErrorState } from "@/components/ui/error-state"
import { LoadingState } from "@/components/ui/loading-state"
import { PageLayout } from "@/components/ui/page-layout"
import { isScreen } from "@/components/ui/resource-kit"
import { cn } from "@/lib/utils"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

/** The room a resource's screen takes: the page's, or `className`'s. */
function ScreenFrame({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <PageLayout variant="workspace">
      <div className={cn("flex min-h-0 w-full min-w-0 flex-1 flex-col gap-group", className)}>{children}</div>
    </PageLayout>
  )
}

/** Whether a record has a page this session can open, where a create goes once it's saved. */
function hasRecordPage<T, Id, F>(resource: Resource<T, Id, F>, row: T, session: Session | undefined): boolean {
  return resource.check(ResourceAction.get, row, { session }).kind === DecisionKind.allowed
}

type ResourceRecordMissingProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  /** The session may not see the record, or the page. */
  forbidden?: boolean
  /** Why it may not, in place of nothing. */
  reason?: string | undefined
  error?: ServiceError | undefined
  /** Reads it again, after an error that isn't "it doesn't exist" or "you can't see it". */
  onRetry?: (() => unknown) | undefined
  /** `EmptySize.page` by default. */
  size?: EmptySize
}

/** A page the session may not open, with why. */
function ResourceForbidden({ reason }: { reason?: string | undefined }) {
  const labels = useLabels(dataLabelsOf)
  return (
    <Empty size="page" data-slot="resource-forbidden">
      <EmptyHeader>
        <EmptyTitle render={(props) => <h1 {...props}>{labels.forbiddenPage}</h1>} />
        {reason === undefined || reason === "" ? null : <EmptyDescription>{reason}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  )
}

/**
 * A record's page without its record: it doesn't exist (a 404), the session can't see it (a 403), or it couldn't be read,
 * with a retry.
 */
function ResourceRecordMissing<T, Id, F>({
  resource: resourceProp,
  forbidden = false,
  reason,
  error,
  onRetry,
  size = EmptySize.page,
}: ResourceRecordMissingProps<T, Id, F>) {
  const errorText = useErrorText()
  const { labels, errors, resource } = useResourceLayer(resourceProp)
  const one = resource.label(1)
  const refused = forbidden || error?.kind === ServiceErrorKind.forbidden
  if (!refused && error !== undefined && error.kind !== ServiceErrorKind.notFound) {
    const failed = { size, title: labels.errorTitleOne(one), message: errorText(errors.classify(error)) }
    return onRetry === undefined ? (
      <ErrorState {...failed} />
    ) : (
      <ErrorState {...failed} onRetry={onRetry} labels={{ retry: labels.retry }} />
    )
  }
  return (
    <Empty size={size} data-slot="resource-detail-missing">
      <EmptyHeader>
        <EmptyTitle>{refused ? labels.forbidden(one) : labels.notFound(one)}</EmptyTitle>
        {reason === undefined || reason === "" ? null : <EmptyDescription>{reason}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  )
}

type OwnRecordScreenProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id
  screen: typeof ScreenKind.detail | typeof ScreenKind.edit
  component: ComponentType<{ resource: Resource<T, Id, F>; id: Id; row: T }>
}

function OwnRecordScreen<T, Id, F>({
  resource: resourceProp,
  id,
  screen,
  component: Own,
}: OwnRecordScreenProps<T, Id, F>) {
  const { labels, session, resource } = useResourceLayer(resourceProp)
  const editing = screen === ScreenKind.edit
  const shown = pathsOf(resource.recordColumns().filter((column) => !column.hidden))
  const { row, isLoading, error, refetch } = useResource(
    resource,
    id,
    editing ? {} : { paths: shown, refresh: { interval: resource.refresh.interval } },
  )
  if (isLoading) return <LoadingState label={labels.loading} />
  if (row === undefined) return <ResourceRecordMissing resource={resource} error={error} onRetry={refetch} />
  if (resource.check(ResourceAction.get, row, { session }).kind !== DecisionKind.allowed)
    return <ResourceRecordMissing resource={resource} forbidden />
  const refused = editing
    ? decisionReason(resource.check(ResourceAction.update, row, { session, notAllowed: labels.notAllowed }))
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
  screen: ScreenKind
  id?: Id | undefined
  /** The app's components; the resource's `routes` by default. */
  screens?: ResourceScreens<T, Id, F>
  /** The block's screen, where the app has none of its own. */
  children: ReactNode
}

function isRecordScreen(screen: ScreenKind): screen is typeof ScreenKind.detail | typeof ScreenKind.edit {
  return screen === ScreenKind.detail || screen === ScreenKind.edit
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

export { hasRecordPage, ResourceForbidden, ResourceOwnScreen, ResourceRecordMissing, ScreenFrame }
export type { ResourceOwnScreenProps, ResourceRecordMissingProps }
