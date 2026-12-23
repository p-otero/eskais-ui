import { data, defineResource, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { render, screen } from "@testing-library/react"
import { beforeAll, expect, test } from "vitest"
import { z } from "zod"

import { number, text } from "@/components/ui/fields"
import { ResourceForm } from "@/components/ui/resource-form"
import { loadLazyModules } from "@/components/ui/use-lazy-module"

beforeAll(loadLazyModules)

const fields = {
  id: data(z.number()),
  name: text({ label: "Name", required: true }),
  stock: number({ label: "Stock", required: true }),
  weight: number({ label: "Weight" }),
}
const items = defineResource("required-items", {
  one: "Item",
  other: "Items",
  title: (row) => row.name,
  fields,
  service: memoryService({ rows: [{ id: 1, name: "Box", stock: 4, weight: 2 }] }),
})

const requiredOf = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label).required

test.each([undefined, 1])("a required field says so whatever its type, in a create and in an edit (%s)", async (id) => {
  render(
    <DataLayer user={null}>
      <ResourceForm resource={items} {...(id === undefined ? {} : { id })} draft={false} />
    </DataLayer>,
  )
  await screen.findByLabelText<HTMLInputElement>(/^Name/u)
  expect([requiredOf(/^Name/u), requiredOf(/^Stock/u), requiredOf(/^Weight/u)]).toEqual([true, true, false])
})
