"use client"

import { FormStage, permitted, ResourceAction, ResourceFormMode, type AnyResource } from "@eskais/app-sdk"
import { useResourceLayer } from "@eskais/app-sdk/react"
import { PlusIcon } from "lucide-react"

import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"

type ResourceRelatedRowsProps = {
  /** The related resource, like order lines. */
  resource: AnyResource
  /** Its field that holds the parent's id, like `orderId`. */
  foreignKey: string
  parentId: unknown
}

/**
 * The records of a `hasMany` on a record's page: a `ResourceTable` fixed to the parent, without the parent's
 * column, and New, whose form starts with the parent's id.
 */
function ResourceRelatedRows({ resource: resourceProp, foreignKey, parentId }: ResourceRelatedRowsProps) {
  const { labels, session, resource } = useResourceLayer(resourceProp)
  const columns = permitted(resource.columns(), session, resource).filter(
    (column) => column.key !== foreignKey && column.relation?.key !== foreignKey,
  )
  const canCreate = resource.check(ResourceAction.create, undefined, session) === true
  return (
    <div data-slot="resource-related-rows" className="flex flex-col gap-items">
      {canCreate ? (
        <div className="flex justify-end">
          <ResourceForm
            resource={resource}
            mode={ResourceFormMode.dialog}
            defaults={{ [foreignKey]: parentId }}
            fields={resource
              .fields(FormStage.create)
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
        </div>
      ) : null}
      <ResourceTable
        resource={resource}
        filter={{ [foreignKey]: parentId }}
        columns={columns.map((column) => column.key)}
        toolbar={false}
      />
    </div>
  )
}

export { ResourceRelatedRows }
export type { ResourceRelatedRowsProps }
