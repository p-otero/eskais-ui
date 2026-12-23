"use client"

import {
  DecisionKind,
  FormLayout,
  ResourceAction,
  ScreenKind,
  SessionStatus,
  type Resource,
  type ResourceScreens,
} from "@eskais/app-sdk"
import { useResource, useResourceLayer } from "@eskais/app-sdk/react"
import { useSyncExternalStore } from "react"

import { LoadingState } from "@/components/ui/loading-state"
import { PageHeader } from "@/components/ui/page-header"
import { ResourceDetail, type ResourceDetailProps } from "@/components/ui/resource-detail"
import { LazyResourceForm } from "@/components/ui/resource-form-lazy"
import {
  hasRecordPage,
  ResourceForbidden,
  ResourceOwnScreen,
  ResourceRecordMissing,
  ScreenFrame,
} from "@/components/ui/resource-own-screen"

type ResourceScreenProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  /** Which one, and its record's id: the router's path by default (`/customers/new`, `/customers/7`, `/customers/7/edit`). */
  screen?: ScreenKind
  id?: Id
  /** The record's page, as `ResourceDetail` takes it. */
  detail?: Omit<ResourceDetailProps<T, Id, F>, "resource" | "id">
  /** After a create: the new record's page by default, or the list when the session can't open it. */
  onCreated?: (row: T) => void
  /** The app's components in place of these; the resource's `routes` by default. */
  screens?: ResourceScreens<T, Id, F>
}

type CreateScreenProps<T, Id, F> = { resource: Resource<T, Id, F>; onCreated: ((row: T) => void) | undefined }

function CreateScreen<T, Id, F>({ resource: resourceProp, onCreated }: CreateScreenProps<T, Id, F>) {
  const { labels, router, session, resource } = useResourceLayer(resourceProp)
  if (session?.status === SessionStatus.loading) return <LoadingState label={labels.loading} />
  const allowed = resource.check(ResourceAction.create, undefined, { session, notAllowed: labels.notAllowed })
  if (allowed.kind !== DecisionKind.allowed) return <ResourceForbidden reason={allowed.reason} />
  return (
    <ScreenFrame className="max-w-2xl gap-section">
      <PageHeader title={resource.createLabel ?? labels.create(resource.label(1))} />
      <LazyResourceForm
        resource={resource}
        layout={FormLayout.grid}
        onSaved={(row) => {
          if (onCreated) onCreated(row)
          else
            router?.navigate(
              hasRecordPage(resource, row, session) ? resource.paths.detail(resource.idOf(row)) : resource.paths.list(),
            )
        }}
        onCancel={() => router?.navigate(resource.paths.list())}
      />
    </ScreenFrame>
  )
}

function EditScreen<T, Id, F>({ resource: resourceProp, id }: { resource: Resource<T, Id, F>; id: Id }) {
  const { labels, router, session, resource } = useResourceLayer(resourceProp)
  const { row, error, refetch } = useResource(resource, id)
  if (row === undefined && error === undefined) return <LoadingState label={labels.loading} />
  if (row === undefined) return <ResourceRecordMissing resource={resource} error={error} onRetry={refetch} />
  const allowed = resource.check(ResourceAction.update, row, { session, notAllowed: labels.notAllowed })
  if (allowed.kind !== DecisionKind.allowed) return <ResourceForbidden reason={allowed.reason} />
  return (
    <ScreenFrame className="max-w-2xl gap-section">
      <PageHeader title={labels.editRecord(resource.title(row))} />
      <LazyResourceForm
        resource={resource}
        id={id}
        layout={FormLayout.grid}
        onSaved={(saved) => router?.navigate(resource.paths.detail(resource.idOf(saved)))}
        onCancel={() => router?.navigate(resource.paths.detail(id))}
      />
    </ScreenFrame>
  )
}

/**
 * A resource's screens beside its list: the record's page, its edit form and the form for a new one, each at its own
 * path. A form the session may not use (`can` refuses it, or answers `Hidden`) is the forbidden page, with why.
 */
function ResourceScreen<T, Id, F>({
  resource: resourceProp,
  screen: screenProp,
  id: idProp,
  detail,
  onCreated,
  screens,
}: ResourceScreenProps<T, Id, F>) {
  const { router, resource } = useResourceLayer(resourceProp)
  const path = () => router?.location().pathname
  const pathname = useSyncExternalStore((listener) => router?.subscribe(listener) ?? (() => {}), path, path)
  const match = pathname === undefined ? undefined : resource.match(pathname)
  const screen = screenProp ?? match?.screen
  const id = idProp ?? (match?.id === undefined ? undefined : resource.parseId(match.id))
  if (screen === undefined || screen === ScreenKind.list) return null
  const own = { resource, screen, id, ...(screens === undefined ? {} : { screens }) }
  if (screen === ScreenKind.create)
    return (
      <ResourceOwnScreen {...own}>
        <CreateScreen resource={resource} onCreated={onCreated} />
      </ResourceOwnScreen>
    )
  if (id === undefined) return null
  return (
    <ResourceOwnScreen {...own}>
      {screen === ScreenKind.edit ? (
        <EditScreen key={resource.idKey(id)} resource={resource} id={id} />
      ) : (
        <ScreenFrame>
          <ResourceDetail resource={resource} id={id} {...detail} />
        </ScreenFrame>
      )}
    </ResourceOwnScreen>
  )
}

export { ResourceScreen }
export type { ResourceScreenProps }
