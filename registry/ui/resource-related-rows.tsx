"use client"

import { DecisionKind, FormStage, ResourceAction, ResourceFormMode, type AnyResource } from "@eskais/app-sdk"
import { useResourceLayer } from "@eskais/app-sdk/react"
import { PlusIcon } from "lucide-react"

import { permitted } from "@/components/ui/resource-kit"
import { LazyResourceForm } from "@/components/ui/resource-form-lazy"
import { ResourceTable } from "@/components/ui/resource-table"

type ResourceRelatedRowsProps = {
  resource: AnyResource
  foreignKey: string
  parentId: unknown
}

/**
 * The records of a `hasMany` on a record's page: a `ResourceTable` fixed to the parent, without the parent's
 * column, and New, whose form starts with the parent's id.
 */
function ResourceRelatedRows({ resource: resourceProp, foreignKey, parentId }: ResourceRelatedRowsProps) {
  const { labels, session, resource } = useResourceLayer(resourceProp)
  const columns = permitted(resource.columns(), session).filter(
    (column) => column.key !== foreignKey && column.relation?.key !== foreignKey,
  )
  const canCreate = resource.check(ResourceAction.create, undefined, { session }).kind === DecisionKind.allowed
  return (
    <div data-slot="resource-related-rows" className="min-w-0">
      <ResourceTable
        resource={resource}
        filter={{ [foreignKey]: parentId }}
        columns={columns.map((column) => column.key)}
        createButton={
          canCreate ? (
            <LazyResourceForm
              resource={resource}
              mode={ResourceFormMode.dialog}
              defaults={{ [foreignKey]: parentId }}
              fields={resource
                .formFields(FormStage.create)
                .map((field) => field.key)
                .filter((key) => key !== foreignKey)}
              draft={false}
              trigger={
                <>
                  <PlusIcon />
                  {resource.createLabel ?? labels.create(resource.label(1))}
                </>
              }
            />
          ) : undefined
        }
      />
    </div>
  )
}

export { ResourceRelatedRows }
export type { ResourceRelatedRowsProps }
